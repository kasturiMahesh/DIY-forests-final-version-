"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { formatMinor, type Currency } from "@/lib/pricing";
import {
  HALF_REFUND_DAYS,
  REFUND_BANK_DAYS,
  refundAmountFor,
  refundPercentFor,
} from "@/lib/refund-policy";
import { REFUND_POLICY_PATH } from "@/lib/support-info";
import { focusSafe, useFocusTrap } from "@/lib/use-focus-trap";

const MAX_REASON = 500;

/**
 * "Cancel booking" button + confirmation dialog for one CONFIRMED upcoming booking. The refund shown is a preview
 * computed with the same policy function as the server, at the moment the dialog opens; the server recomputes it
 * with its own clock when the customer confirms, and that is what is actually refunded.
 */
export function CancelBooking(props: {
  bookingId: string;
  title: string;
  startsAt: string;
  currency: Currency;
  totalAmountMinor: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<{ percent: 0 | 50 | 100; amount: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const reasonId = useId();

  const close = useCallback(() => {
    if (busy) return;
    setOpen(false);
    setError("");
    focusSafe(triggerRef.current);
  }, [busy]);
  useFocusTrap(open, boxRef, close);

  useEffect(() => {
    if (!open) return;
    boxRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);

  const openDialog = () => {
    const percent = refundPercentFor(new Date(props.startsAt), new Date());
    setPreview({ percent, amount: refundAmountFor(props.totalAmountMinor, percent) });
    setOpen(true);
  };

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(props.bookingId)}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "We couldn't cancel this booking. Please try again.");
        setBusy(false);
        return;
      }
      setOpen(false);
      setBusy(false);
      router.refresh();
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-outline bk-cancel"
        onClick={openDialog}
      >
        Cancel booking
      </button>
      {open && preview && (
        <div className="modal-scrim open" onClick={(e) => e.target === e.currentTarget && close()}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            ref={boxRef}
          >
            <h2 id={titleId} className="bk-dialog-title">
              Cancel this booking?
            </h2>
            <p className="bk-dialog-for">{props.title}</p>
            <div className="bk-refund" aria-live="polite">
              {preview.amount > 0 ? (
                <>
                  <p>
                    If you cancel now, you get a <strong>{preview.percent}% refund</strong>:
                  </p>
                  <p className="bk-refund-amount">{formatMinor(props.currency, preview.amount)}</p>
                  <p className="bk-refund-note">
                    of the {formatMinor(props.currency, props.totalAmountMinor)} you paid. It goes
                    back to your original payment method; banks usually take {REFUND_BANK_DAYS}.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>No refund.</strong> The webinar starts in less than {HALF_REFUND_DAYS}{" "}
                    days, so cancelling now doesn&apos;t refund the{" "}
                    {formatMinor(props.currency, props.totalAmountMinor)} you paid.
                  </p>
                </>
              )}
              <p className="bk-refund-note">
                <Link href={REFUND_POLICY_PATH} target="_blank">
                  Read the refund policy
                </Link>
              </p>
            </div>
            <div className="auth-field">
              <label htmlFor={reasonId} className="auth-label">
                Reason (optional)
              </label>
              <textarea
                id={reasonId}
                className="bk-reason"
                rows={3}
                maxLength={MAX_REASON}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            {error && (
              <p className="auth-error auth-error-form" role="alert">
                {error}
              </p>
            )}
            <div className="bk-actions">
              <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy}>
                {busy ? "Cancelling…" : "Yes, cancel booking"}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={close}
                disabled={busy}
                data-autofocus
              >
                Keep my booking
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
