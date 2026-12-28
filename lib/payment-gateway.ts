// Payment gateway abstraction. PAYMENT_GATEWAY_MODE selects the implementation:
//   simulated (default): no network, no keys. Orders are `sim_<id>`; the dev-only "Simulated Payment" screen
//                        drives the SAME webhook-processing function the real webhook route uses.
//   razorpay:            Razorpay Test Mode over its REST API (orders, refunds) with real HMAC webhook
//                        verification. Live Mode keys are refused outright.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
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
        /** Our booking id (we always send it as the refund receipt). */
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
   * Refunds `amountMinor` of a captured payment. `receipt` is the booking id. Idempotent per receipt: if a refund
   * with this receipt already exists for the payment, that refund is returned and no new one is made.
   */
  refund(paymentId: string, amountMinor: number, receipt: string): Promise<GatewayRefund>;
  /** `signature` is the X-Razorpay-Signature header; `rawBody` is the exact request body text. */
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
}

/** Throws on an unknown value: a typo must not silently fall back to a different mode. */
export function getGatewayMode(): GatewayMode {
  // Defence in depth behind lib/env-check.ts: production never runs the simulated gateway.
  if (
    process.env.NODE_ENV === "production" &&
    process.env.PAYMENT_GATEWAY_MODE?.trim().toLowerCase() !== "razorpay"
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

class SimulatedGateway implements PaymentGateway {
  readonly mode = "simulated" as const;
  async createOrder(amountMinor: number, currency: Currency, receiptId: string) {
    return { id: `sim_${newId()}`, amountMinor, currency, receipt: receiptId };
  }
  /** One refund per booking: the id is derived from the receipt, so a repeat call returns the same refund. */
  async refund(_paymentId: string, amountMinor: number, receipt: string): Promise<GatewayRefund> {
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      throw new GatewayError("rejected", "Invalid refund amount.");
    }
    return { id: `rfnd_sim_${receipt}`, status: "pending" };
  }
  verifyWebhookSignature(): boolean {
    return true; // simulated events are produced in-process; there is no external sender to authenticate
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

  /** Test Mode only: live keys are refused outright, and anything that is not an rzp_test_ key is rejected. */
  private credentials() {
    const keyId = process.env.RAZORPAY_KEY_ID ?? "";
    const keySecret = process.env.RAZORPAY_KEY_SECRET ?? "";
    if (keyId.startsWith("rzp_live_")) {
      throw new GatewayError(
        "not_configured",
        "Razorpay Live Mode keys are not allowed in this project (Test Mode only).",
      );
    }
    if (!keyId.startsWith("rzp_test_") || !keySecret) {
      throw new GatewayError(
        "not_configured",
        "Razorpay is not configured: set RAZORPAY_KEY_ID (rzp_test_...) and RAZORPAY_KEY_SECRET.",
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
      );
    }
    if (!res.ok) {
      // e.g. 400 BAD_REQUEST_ERROR: invalid amount/currency, "International payments" not enabled for USD,
      // or a refund larger than what is left on the payment.
      throw new GatewayError(
        "rejected",
        `The payment provider could not ${what}.`,
        data?.error?.description ?? `HTTP ${res.status}`,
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
    // Idempotency: Razorpay has no idempotency key for refunds, so look for one we already made for this booking
    // (e.g. an earlier call that timed out after Razorpay accepted it) before making a new one. Without this, a
    // retry of a 50% refund could refund the other half too.
    const existing = await this.request("GET", `${base}/refunds?count=100`, "look up refunds");
    const items = Array.isArray(existing.items)
      ? (existing.items as Record<string, unknown>[])
      : [];
    const mine = items.find((r) => r.receipt === receipt && r.status !== "failed");
    if (mine && typeof mine.id === "string") {
      return { id: mine.id, status: String(mine.status ?? "pending") };
    }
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

  verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !signature) return false; // fail closed
    const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(signature.trim(), "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  }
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
  return {
    eventId: `evt_sim_${newId()}`,
    payload: {
      entity: "event",
      event: outcome === "processed" ? "refund.processed" : "refund.failed",
      contains: ["refund"],
      payload: {
        refund: {
          entity: {
            id: r.refundId,
            entity: "refund",
            payment_id: r.paymentId,
            amount: r.amountMinor,
            currency: r.currency,
            status: outcome,
            receipt: r.receipt,
          },
        },
      },
      created_at: Math.floor(Date.now() / 1000),
    },
  };
}
