"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BookingView, PaymentInfo } from "@/lib/booking-service";
import { formatMinor } from "@/lib/pricing";

// The slice of Razorpay Checkout.js we use.
interface RazorpayCheckoutOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color?: string };
  handler: (response: {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
  }) => void;
  /** Seconds until Razorpay closes the popup by itself. */
  timeout?: number;
  modal?: { ondismiss?: () => void };
}
interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", cb: (r: { error?: { description?: string } }) => void) => void;
}
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayInstance;
  }
}

const CHECKOUT_JS = "https://checkout.razorpay.com/v1/checkout.js";
const POLL_MS = 2000;
const POLL_TIMEOUT_MS = 90_000;

function loadCheckoutJs(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = CHECKOUT_JS;
    s.async = true;
    s.onload = () => resolve(!!window.Razorpay);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

type Phase = "ready" | "opening" | "confirming" | "review" | "slow" | "error" | "expired";

/**
 * Real Razorpay Checkout. Opens Razorpay's popup for the server-created order. The booking is NEVER confirmed by
 * the browser: on success it sends Razorpay's payment id, order id and signature to the server, which checks the
 * signature and then asks Razorpay itself (verify-payment). It then polls the booking's status, which also asks
 * Razorpay while unpaid, and the signed webhook confirms it too, whichever comes first.
 */
export function RazorpayPayment({
  booking,
  payment,
  name,
  email,
  onConfirmed,
  onRetry,
}: {
  booking: BookingView;
  payment: PaymentInfo;
  name: string;
  email: string;
  onConfirmed: () => void;
  onRetry: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [message, setMessage] = useState("");
  const stop = useRef(false);
  const deadline = useRef(0);

  useEffect(() => {
    deadline.current = performance.now() + payment.holdSecondsLeft * 1000;
  }, [payment]);

  useEffect(() => {
    stop.current = false; // React dev mode mounts twice; without this reset, polling never runs under `npm run dev`
    return () => void (stop.current = true);
  }, []);

  const poll = useCallback(async () => {
    const started = Date.now();
    while (!stop.current && Date.now() - started < POLL_TIMEOUT_MS) {
      try {
        const res = await fetch(`/api/bookings/${booking.id}/status`, { cache: "no-store" });
        if (res.ok) {
          const d = (await res.json()) as { status: string; underReview?: boolean };
          if (d.status === "CONFIRMED") return onConfirmed();
          if (d.underReview) return setPhase("review");
          // FAILED is not an answer here: we only poll after a SUCCESSFUL attempt, so it is left over from an
          // earlier decline on the same order and the capture webhook is still on its way.
        }
      } catch {
        // keep polling
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    if (!stop.current) setPhase("slow");
  }, [booking.id, onConfirmed]);

  /** Hands Razorpay's success values to the server, which checks them with Razorpay; then polls. */
  const verifyThenPoll = useCallback(
    async (r: {
      razorpay_payment_id: string;
      razorpay_order_id: string;
      razorpay_signature: string;
    }) => {
      try {
        const res = await fetch(`/api/bookings/${booking.id}/verify-payment`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            razorpay_payment_id: r.razorpay_payment_id,
            razorpay_order_id: r.razorpay_order_id,
            razorpay_signature: r.razorpay_signature,
          }),
        });
        const d = (await res.json().catch(() => ({}))) as {
          status?: string;
          underReview?: boolean;
        };
        if (stop.current) return;
        if (d.status === "CONFIRMED") return onConfirmed();
        if (d.underReview) return setPhase("review");
      } catch {
        // fall through to polling: the server keeps checking with Razorpay
      }
      if (!stop.current) void poll();
    },
    [booking.id, onConfirmed, poll],
  );

  const pay = async () => {
    if (!payment.keyId) {
      setMessage("Payments are not configured correctly. Please contact support.");
      return setPhase("error");
    }
    setPhase("opening");
    setMessage("");
    if (!(await loadCheckoutJs()) || !window.Razorpay) {
      setMessage("We couldn't load the payment window. Check your connection and try again.");
      return setPhase("error");
    }
    // Never take money for a seat we no longer hold.
    const secondsLeft = Math.floor((deadline.current - performance.now()) / 1000);
    if (secondsLeft <= 0) return setPhase("expired");
    const rzp = new window.Razorpay({
      key: payment.keyId,
      order_id: payment.orderId, // the server-created order: amount and currency are fixed by it
      amount: payment.amountMinor,
      currency: payment.currency,
      name: "DIY Forests",
      description: booking.session.title,
      prefill: { name, email, contact: `${booking.countryCode}${booking.phone}` },
      theme: { color: "#493631" },
      timeout: secondsLeft,
      // Success in the popup is NOT confirmation: the server checks it with Razorpay before confirming.
      handler: (response) => {
        setMessage(""); // clear any earlier decline
        setPhase("confirming");
        void verifyThenPoll(response);
      },
      modal: { ondismiss: () => setPhase((p) => (p === "confirming" ? p : "ready")) },
    });
    rzp.on("payment.failed", (r) => {
      // The popup lets the customer retry on the same order; just show what went wrong.
      setMessage(r.error?.description ?? "The payment didn't go through. You can try again.");
    });
    rzp.open();
    setPhase("ready");
  };

  const expires = new Date(booking.expiresAt).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <div className="sim-pay" data-testid="razorpay-payment">
      <h3>Complete your booking</h3>
      <div className="order-line">
        <span>
          {booking.session.title}
          <small>Booking {booking.id}</small>
        </span>
        <span>{formatMinor(payment.currency, payment.amountMinor)}</span>
      </div>
      <p className="sim-pay-hold">Your seat is held until {expires}.</p>
      {message && (
        <p className="auth-error auth-error-form" role="alert">
          {message}
        </p>
      )}
      {phase === "confirming" && (
        <p role="status">Payment received. Confirming your booking, this takes a few seconds…</p>
      )}
      {phase === "review" && (
        <p role="status">
          Your payment needs a manual review before the seat is confirmed. We will email you.
        </p>
      )}
      {phase === "slow" && (
        <p role="status">
          We haven&apos;t received the payment confirmation yet. If money was taken, your booking
          will confirm shortly and appear under My bookings; you don&apos;t need to pay again.
        </p>
      )}
      {phase === "expired" && <p role="status">Your seat hold has ended. Start again to book.</p>}
      {phase === "expired" ? (
        <button className="btn btn-primary btn-block" onClick={onRetry} data-autofocus>
          Start again
        </button>
      ) : (
        phase !== "confirming" &&
        phase !== "review" &&
        phase !== "slow" && (
          <button
            className="btn btn-primary btn-block"
            onClick={pay}
            disabled={phase === "opening"}
            data-autofocus
          >
            {phase === "opening"
              ? "Opening…"
              : `Pay ${formatMinor(payment.currency, payment.amountMinor)}`}
          </button>
        )
      )}
    </div>
  );
}
