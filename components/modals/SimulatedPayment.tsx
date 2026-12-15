"use client";

import { useState } from "react";
import type { BookingView, PaymentInfo } from "@/lib/booking-service";
import { formatMinor } from "@/lib/pricing";

type Outcome = "success" | "failed";
type Props = {
  booking: BookingView;
  payment: PaymentInfo;
  /** The booking is CONFIRMED (the confirmation email has been sent to the account email). */
  onConfirmed: () => void;
  /** The payment failed: go back to the form to try again. */
  onRetry: () => void;
};

/**
 * DEV-ONLY stand-in for the Razorpay checkout. The checkout only renders this when the server says the
 * gateway mode is "simulated" (the payment info comes from POST /api/bookings), and the route it calls
 * answers 404 in any other mode.
 */
export function SimulatedPayment({ booking, payment, onConfirmed, onRetry }: Props) {
  const [busy, setBusy] = useState<Outcome | null>(null);
  const [notice, setNotice] = useState<{
    kind: "failed" | "review" | "error";
    text: string;
  } | null>(null);

  const run = async (outcome: Outcome) => {
    setBusy(outcome);
    setNotice(null);
    try {
      const res = await fetch("/api/payments/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id, outcome }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: { result: string };
        booking?: { status: string };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setNotice({
          kind: "error",
          text: data.error ?? "The simulated payment could not be processed.",
        });
      } else if (data.booking?.status === "CONFIRMED") {
        return onConfirmed();
      } else if (data.booking?.status === "FAILED") {
        setNotice({ kind: "failed", text: "The simulated payment failed. No money was taken." });
      } else {
        setNotice({
          kind: "review",
          text: "The payment was received but needs a manual review before the seat is confirmed. We will email you.",
        });
      }
    } catch {
      setNotice({
        kind: "error",
        text: "We couldn't reach the server. Check your connection and try again.",
      });
    }
    setBusy(null);
  };

  const expires = new Date(booking.expiresAt).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <div className="sim-pay" data-testid="simulated-payment">
      <span className="sim-pay-badge">Simulated Payment</span>
      <h3>Complete your booking</h3>
      <p style={{ marginBottom: 8 }}>
        This is a <strong>test screen</strong>: no real payment is made. Choose an outcome to see
        what the real checkout would do.
      </p>
      <div className="order-line">
        <span>
          {booking.session.title}
          <small>Booking {booking.id}</small>
        </span>
        <span>{formatMinor(payment.currency, payment.amountMinor)}</span>
      </div>
      <p className="sim-pay-hold">Your seat is held until {expires}.</p>
      {notice && (
        <p className="auth-error auth-error-form" role="alert">
          {notice.text}
        </p>
      )}
      {notice?.kind === "failed" ? (
        <button className="btn btn-primary btn-block" onClick={onRetry} data-autofocus>
          Try again
        </button>
      ) : (
        <div className="sim-pay-actions">
          <button
            className="btn btn-primary btn-block"
            onClick={() => run("success")}
            disabled={busy !== null}
            data-autofocus
          >
            {busy === "success" ? "Processing…" : "Simulate successful payment"}
          </button>
          <button
            className="btn btn-block sim-pay-fail"
            onClick={() => run("failed")}
            disabled={busy !== null}
          >
            {busy === "failed" ? "Processing…" : "Simulate failed payment"}
          </button>
        </div>
      )}
    </div>
  );
}
