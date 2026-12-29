// Payment gateway abstraction. PAYMENT_GATEWAY_MODE selects the implementation:
//   simulated (default): no network, no keys. Orders are `sim_<id>`; the dev-only "Simulated Payment" screen
//                        drives the SAME webhook-processing function the real webhook route uses.
//   razorpay:            Razorpay over its REST API (orders, refunds) with real HMAC webhook verification.
//                        Test Mode (rzp_test_ keys) unless RAZORPAY_ALLOW_LIVE=true, which then REQUIRES an
//                        rzp_live_ key (see lib/env-check.ts razorpayKeyProblems; the server will not start
//                        with a mismatch).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isLocalProductionCheck, razorpayKeyProblems } from "./env-check";
import type { Currency } from "./pricing";

export type GatewayMode = "simulated" | "razorpay";

/** The subset of Razorpay's webhook body we read. Same shape for real and simulated events. */
export interface RazorpayWebhookPayload {
  entity: "event";
  account_id?: string;
  event: string; // "payment.captured" | "payment.failed" | "refund.processed" | "refund.failed" | ...
  contains?: string[];
  payload: {
    /** Present on payment.* events (and alongside the refund on refund.* events). */
    payment?: {
      entity: {
        id: string;
        entity?: "payment";
        order_id: string;
        /** Minor units (paise / cents). */
        amount: number;
        currency: string;
        status: string;
        method?: string;
        error_code?: string;
        error_description?: string;
      };
    };
    /** Present on refund.* events. */
    refund?: {
      entity: {
        id: string;
        entity?: "refund";
        payment_id: string;
        /** Minor units (paise / cents). */
        amount: number;
        currency: string;
        status: string;
        /** Our refund attempt id (BookingRefund.id), sent as the refund receipt. */
        receipt?: string | null;
      };
    };
  };
  created_at?: number;
}

export interface GatewayRefund {
  id: string;
  /** The gateway's refund status at creation ("pending" / "processed"); the webhook is the source of truth. */
  status: string;
}

/** A refund as the gateway reports it right now (GET /v1/refunds/{id}, or the payment's refund list). */
export interface GatewayRefundInfo {
  id: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  /** Razorpay: "pending" | "processed" | "failed". */
  status: string;
  receipt: string | null;
}

/** A payment as the gateway reports it right now (GET /v1/payments/{id}, or an order's payment list). */
export interface GatewayPaymentInfo {
  id: string;
  orderId: string | null;
  amountMinor: number;
  currency: string;
  /** Razorpay: "created" | "authorized" | "captured" | "refunded" | "failed". Only "captured" is paid. */
  status: string;
  method: string | null;
  /** Unix seconds. */
  createdAt: number | null;
}

export interface GatewayOrder {
  id: string;
  amountMinor: number;
  currency: Currency;
  receipt: string;
}

/** Why a gateway call failed. Messages are safe to show; `detail` (the gateway's own words) is for logs. */
export type GatewayErrorCode = "not_configured" | "auth" | "rejected" | "network" | "bad_response";

export class GatewayError extends Error {
  constructor(
    readonly code: GatewayErrorCode,
    message: string,
    readonly detail?: string,
    /** The gateway's HTTP status, when it answered at all. */
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

export interface PaymentGateway {
  readonly mode: GatewayMode;
  /** The PUBLIC key id the browser needs to open Razorpay Checkout (never the secret). */
  readonly publicKeyId?: string;
  createOrder(amountMinor: number, currency: Currency, receiptId: string): Promise<GatewayOrder>;
  /**
   * Refunds `amountMinor` of a captured payment. `receipt` is the refund attempt id. Idempotent per receipt: if a
   * refund with this receipt already exists for the payment, that refund is returned and no new one is made.
   */
  refund(paymentId: string, amountMinor: number, receipt: string): Promise<GatewayRefund>;
  /** The refund's current state at the gateway (Razorpay: GET /v1/refunds/{id}). */
  fetchRefund(refundId: string): Promise<GatewayRefundInfo>;
  /** The payment's refund made with this receipt, or null if the gateway has none. */
  findRefundByReceipt(paymentId: string, receipt: string): Promise<GatewayRefundInfo | null>;
  /** `signature` is the X-Razorpay-Signature header; `rawBody` is the exact request body text. */
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
  /**
   * Razorpay Checkout's success signature: HMAC-SHA256 of "order_id|payment_id" with the key secret. Only proves
   * the browser relayed values Razorpay produced; the payment's state must still be fetched from the gateway.
   */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string | null): boolean;
  /** The payment's current state at the gateway (Razorpay: GET /v1/payments/{id}). */
  fetchPayment(paymentId: string): Promise<GatewayPaymentInfo>;
  /** Every payment attempt on the order, oldest first (Razorpay: GET /v1/orders/{id}/payments). */
  fetchOrderPayments(orderId: string): Promise<GatewayPaymentInfo[]>;
}

/** Throws on an unknown value: a typo must not silently fall back to a different mode. */
export function getGatewayMode(): GatewayMode {
  // Defence in depth behind lib/env-check.ts: production never runs the simulated gateway (except the
  // documented LOCAL_PRODUCTION_CHECK on a localhost URL).
  if (
    process.env.NODE_ENV === "production" &&
    process.env.PAYMENT_GATEWAY_MODE?.trim().toLowerCase() !== "razorpay" &&
    !isLocalProductionCheck()
  ) {
    throw new Error(`PAYMENT_GATEWAY_MODE must be "razorpay" in production`);
  }
  const raw = (process.env.PAYMENT_GATEWAY_MODE ?? "simulated").trim().toLowerCase();
  if (raw === "simulated" || raw === "razorpay") return raw;
  throw new Error(`Invalid PAYMENT_GATEWAY_MODE "${raw}" (expected "simulated" or "razorpay")`);
}

/**
 * The single switch for everything simulation-related (simulate route, simulated screen data, the
 * pass-through webhook signature). True ONLY when the mode is exactly "simulated"; a misconfigured value
 * counts as false, so nothing simulated is ever reachable by accident.
 */
export function isSimulationEnabled(): boolean {
  try {
    return getGatewayMode() === "simulated";
  } catch {
    return false;
  }
}

/** Cuid-style unique id (time prefix + random), no extra dependency. */
function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(9).toString("hex")}`;
}

/** Simulated refunds made by this process (they are processed at once, through a simulated refund.processed). */
const simulatedRefunds = new Map<string, GatewayRefundInfo>();

class SimulatedGateway implements PaymentGateway {
  readonly mode = "simulated" as const;
  async createOrder(amountMinor: number, currency: Currency, receiptId: string) {
    return { id: `sim_${newId()}`, amountMinor, currency, receipt: receiptId };
  }
  /** One refund per attempt: the id is derived from the receipt, so a repeat call returns the same refund. */
  async refund(paymentId: string, amountMinor: number, receipt: string): Promise<GatewayRefund> {
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new GatewayError("rejected", "Invalid refund amount.");
    }
    const id = `rfnd_sim_${receipt}`;
    if (!simulatedRefunds.has(id)) {
      // The currency is not known here; the simulated refund event carries the booking's own.
      simulatedRefunds.set(id, {
        id,
        paymentId,
        amountMinor,
        currency: "",
        status: "processed",
        receipt,
      });
    }
    return { id, status: "pending" };
  }
  async fetchRefund(refundId: string): Promise<GatewayRefundInfo> {
    const r = simulatedRefunds.get(refundId);
    if (!r) throw new GatewayError("rejected", "Unknown refund.", undefined, 404);
    return r;
  }
  async findRefundByReceipt(paymentId: string, receipt: string) {
    for (const r of simulatedRefunds.values()) {
      if (r.paymentId === paymentId && r.receipt === receipt) return r;
    }
    return null;
  }
  verifyWebhookSignature(): boolean {
    return true; // simulated events are produced in-process; there is no external sender to authenticate
  }
  /** There is no Razorpay Checkout in simulated mode, so there is never a Checkout signature to accept. */
  verifyCheckoutSignature(): boolean {
    return false;
  }
  async fetchPayment(): Promise<GatewayPaymentInfo> {
    throw new GatewayError("rejected", "Unknown payment.", undefined, 404);
  }
  /** Simulated payments are recorded in-process by the simulate route; there is nothing remote to look up. */
  async fetchOrderPayments(): Promise<GatewayPaymentInfo[]> {
    return [];
  }
}

const RAZORPAY_API = "https://api.razorpay.com";

/** Test-only override (e.g. a local mock server). Ignored in production so it can never redirect real calls. */
function razorpayApiBase(): string {
  const override = process.env.RAZORPAY_API_BASE;
  return process.env.NODE_ENV !== "production" && override
    ? override.replace(/\/+$/, "")
    : RAZORPAY_API;
}

class RazorpayGateway implements PaymentGateway {
  readonly mode = "razorpay" as const;

  get publicKeyId(): string | undefined {
    return process.env.RAZORPAY_KEY_ID || undefined;
  }

  /** The keys, checked against RAZORPAY_ALLOW_LIVE (the same rule the startup guard enforces). */
  private credentials() {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim() ?? "";
    const keySecret = process.env.RAZORPAY_KEY_SECRET ?? "";
    const [problem] = razorpayKeyProblems({ ...process.env, PAYMENT_GATEWAY_MODE: "razorpay" });
    if (problem || !keySecret) {
      throw new GatewayError(
        "not_configured",
        "Payments are not configured correctly. Please contact support.",
        problem ?? "RAZORPAY_KEY_SECRET is not set.",
      );
    }
    return { keyId, keySecret };
  }

  /**
   * One authenticated Razorpay REST call with the shared timeout and error mapping. `what` names the operation in
   * the customer-safe message ("create this order", "make this refund").
   */
  private async request(
    method: "GET" | "POST",
    apiPath: string,
    what: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const { keyId, keySecret } = this.credentials();
    let res: Response;
    try {
      res = await fetch(`${razorpayApiBase()}${apiPath}`, {
        method,
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw new GatewayError(
        "network",
        "Could not reach the payment provider. Please try again.",
        err instanceof Error ? err.message : String(err),
      );
    }
    const data = (await res.json().catch(() => null)) as
      (Record<string, unknown> & { error?: { description?: string; code?: string } }) | null;
    if (res.status === 401 || res.status === 403) {
      throw new GatewayError(
        "auth",
        "The payment provider rejected our credentials. Please contact support.",
        data?.error?.description,
        res.status,
      );
    }
    if (!res.ok) {
      // e.g. 400 BAD_REQUEST_ERROR: invalid amount/currency, "International payments" not enabled for USD,
      // or a refund larger than what is left on the payment.
      throw new GatewayError(
        "rejected",
        `The payment provider could not ${what}.`,
        data?.error?.description ?? `HTTP ${res.status}`,
        res.status,
      );
    }
    if (!data || typeof data !== "object") {
      throw new GatewayError(
        "bad_response",
        "The payment provider returned an unexpected response.",
      );
    }
    return data;
  }

  async createOrder(
    amountMinor: number,
    currency: Currency,
    receiptId: string,
  ): Promise<GatewayOrder> {
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new GatewayError("rejected", "Invalid payment amount.");
    }
    const data = await this.request("POST", "/v1/orders", "create this order", {
      amount: amountMinor,
      currency,
      receipt: receiptId,
    });
    if (typeof data.id !== "string" || data.amount !== amountMinor || data.currency !== currency) {
      throw new GatewayError(
        "bad_response",
        "The payment provider returned an unexpected response.",
      );
    }
    return { id: data.id, amountMinor, currency, receipt: receiptId };
  }

  async refund(paymentId: string, amountMinor: number, receipt: string): Promise<GatewayRefund> {
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new GatewayError("rejected", "Invalid refund amount.");
    }
    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      throw new GatewayError("rejected", "Invalid payment id for a refund.");
    }
    const base = `/v1/payments/${encodeURIComponent(paymentId)}`;
    // Idempotency: Razorpay has no idempotency key for refunds, so look for one already made for this attempt
    // (receipt) before making a new one.
    const mine = await this.findRefundByReceipt(paymentId, receipt);
    if (mine && mine.status !== "failed") return { id: mine.id, status: mine.status };
    const data = await this.request("POST", `${base}/refund`, "make this refund", {
      amount: amountMinor,
      receipt,
    });
    if (typeof data.id !== "string" || data.amount !== amountMinor) {
      throw new GatewayError(
        "bad_response",
        "The payment provider returned an unexpected response.",
      );
    }
    return { id: data.id, status: String(data.status ?? "pending") };
  }

  async fetchRefund(refundId: string): Promise<GatewayRefundInfo> {
    if (!/^rfnd_[A-Za-z0-9]+$/.test(refundId)) {
      throw new GatewayError("rejected", "Invalid refund id.");
    }
    const data = await this.request(
      "GET",
      `/v1/refunds/${encodeURIComponent(refundId)}`,
      "look up this refund",
    );
    const info = toRefundInfo(data);
    if (!info || info.id !== refundId) {
      throw new GatewayError(
        "bad_response",
        "The payment provider returned an unexpected response.",
      );
    }
    return info;
  }

  async findRefundByReceipt(paymentId: string, receipt: string) {
    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      throw new GatewayError("rejected", "Invalid payment id for a refund.");
    }
    const data = await this.request(
      "GET",
      `/v1/payments/${encodeURIComponent(paymentId)}/refunds?count=100`,
      "look up refunds",
    );
    const items = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : [];
    const found = items.map(toRefundInfo).filter((r) => r?.receipt === receipt);
    // A receipt is used for one refund only; prefer a live one if the gateway ever shows more.
    return found.find((r) => r && r.status !== "failed") ?? found[0] ?? null;
  }

  verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
    return hmacMatches(process.env.RAZORPAY_WEBHOOK_SECRET, rawBody, signature);
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string | null): boolean {
    return hmacMatches(process.env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`, signature);
  }

  async fetchPayment(paymentId: string): Promise<GatewayPaymentInfo> {
    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      throw new GatewayError("rejected", "Invalid payment id.");
    }
    const data = await this.request(
      "GET",
      `/v1/payments/${encodeURIComponent(paymentId)}`,
      "look up this payment",
    );
    const info = toPaymentInfo(data);
    if (!info || info.id !== paymentId) {
      throw new GatewayError(
        "bad_response",
        "The payment provider returned an unexpected response.",
      );
    }
    return info;
  }

  async fetchOrderPayments(orderId: string): Promise<GatewayPaymentInfo[]> {
    if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
      throw new GatewayError("rejected", "Invalid order id.");
    }
    const data = await this.request(
      "GET",
      `/v1/orders/${encodeURIComponent(orderId)}/payments`,
      "look up this order's payments",
    );
    if (!Array.isArray(data.items)) {
      throw new GatewayError(
        "bad_response",
        "The payment provider returned an unexpected response.",
      );
    }
    return (data.items as Record<string, unknown>[])
      .map(toPaymentInfo)
      .filter((p): p is GatewayPaymentInfo => p !== null)
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  }
}

/** Constant-time check of a hex HMAC-SHA256. Fails closed when the secret or the signature is missing. */
function hmacMatches(
  secret: string | undefined,
  message: string,
  signature: string | null,
): boolean {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(message, "utf8").digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature.trim(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function toPaymentInfo(p: Record<string, unknown>): GatewayPaymentInfo | null {
  if (
    typeof p.id !== "string" ||
    typeof p.amount !== "number" ||
    typeof p.currency !== "string" ||
    typeof p.status !== "string"
  ) {
    return null;
  }
  return {
    id: p.id,
    orderId: typeof p.order_id === "string" ? p.order_id : null,
    amountMinor: p.amount,
    currency: p.currency,
    status: p.status,
    method: typeof p.method === "string" ? p.method : null,
    createdAt: typeof p.created_at === "number" ? p.created_at : null,
  };
}

function toRefundInfo(r: Record<string, unknown>): GatewayRefundInfo | null {
  if (
    typeof r.id !== "string" ||
    typeof r.payment_id !== "string" ||
    typeof r.amount !== "number" ||
    typeof r.currency !== "string" ||
    typeof r.status !== "string"
  ) {
    return null;
  }
  return {
    id: r.id,
    paymentId: r.payment_id,
    amountMinor: r.amount,
    currency: r.currency,
    status: r.status,
    receipt: typeof r.receipt === "string" ? r.receipt : null,
  };
}

export function getPaymentGateway(): PaymentGateway {
  return getGatewayMode() === "simulated" ? new SimulatedGateway() : new RazorpayGateway();
}

/** Builds an event in the real Razorpay webhook shape. Used ONLY by the simulate route. */
export function buildSimulatedWebhookPayload(
  outcome: "success" | "failed",
  order: { orderId: string; amountMinor: number; currency: Currency },
): { eventId: string; payload: RazorpayWebhookPayload } {
  const paymentId = `pay_sim_${order.orderId.replace(/^sim_/, "")}`; // one payment per order, so a double-click is a no-op
  const base = {
    id: paymentId,
    entity: "payment" as const,
    order_id: order.orderId,
    amount: order.amountMinor,
    currency: order.currency,
    method: "simulated",
  };
  const entity =
    outcome === "success"
      ? { ...base, status: "captured" }
      : {
          ...base,
          status: "failed",
          error_code: "SIMULATED_FAILURE",
          error_description: "Simulated failed payment",
        };
  return {
    eventId: `evt_sim_${newId()}`,
    payload: {
      entity: "event",
      event: outcome === "success" ? "payment.captured" : "payment.failed",
      contains: ["payment"],
      payload: { payment: { entity } },
      created_at: Math.floor(Date.now() / 1000),
    },
  };
}

/**
 * Builds a refund event in the real Razorpay webhook shape, so the ONE processor records it. Used for simulated
 * refunds, and for a refund state fetched from the gateway right before a retry (event id derived from the refund
 * id and status, so the same fetched state is applied only once).
 */
export function buildRefundEventPayload(
  outcome: "created" | "processed" | "failed",
  r: {
    refundId: string;
    paymentId: string;
    amountMinor: number;
    currency: string;
    receipt: string | null;
  },
  eventId: string,
): { eventId: string; payload: RazorpayWebhookPayload } {
  return {
    eventId,
    payload: {
      entity: "event",
      event: `refund.${outcome}`,
      contains: ["refund"],
      payload: {
        refund: {
          entity: {
            id: r.refundId,
            entity: "refund",
            payment_id: r.paymentId,
            amount: r.amountMinor,
            currency: r.currency,
            status: outcome === "created" ? "pending" : outcome,
            receipt: r.receipt,
          },
        },
      },
      created_at: Math.floor(Date.now() / 1000),
    },
  };
}

/** Builds a refund event in the real Razorpay webhook shape. Used ONLY in simulated mode. */
export function buildSimulatedRefundPayload(
  outcome: "processed" | "failed",
  r: {
    refundId: string;
    paymentId: string;
    amountMinor: number;
    currency: Currency;
    receipt: string;
  },
): { eventId: string; payload: RazorpayWebhookPayload } {
  return buildRefundEventPayload(outcome, r, `evt_sim_${newId()}`);
}
