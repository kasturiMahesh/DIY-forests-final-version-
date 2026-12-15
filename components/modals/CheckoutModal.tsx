"use client";

import { useState, type FormEvent } from "react";
import { useSession } from "next-auth/react";
import { COUNTRY_CODES } from "@/lib/country-codes";
import { WEBINAR_RESERVE_PATH } from "@/lib/auth-routes";
import type { BookingView, PaymentInfo } from "@/lib/booking-service";
import { priceCart } from "@/lib/cart-pricing";
import { formatMinor } from "@/lib/pricing";
import { useRequireSession } from "@/lib/use-require-session";
import { prefersReducedMotion } from "@/lib/use-drag-scroll";
import { useUI } from "@/lib/ui-context";
import { CloseIcon } from "../Icons";
import { RazorpayPayment } from "./RazorpayPayment";
import { SimulatedPayment } from "./SimulatedPayment";

function fireConfetti() {
  if (prefersReducedMotion()) return;
  const colors = ["#493631", "#A5644B", "#D3A080", "#F7F1E4", "#C77F65"];
  for (let i = 0; i < 28; i++) {
    const piece = document.createElement("div");
    piece.className = "confetti-piece";
    piece.style.left = Math.random() * 100 + "vw";
    piece.style.background = colors[Math.floor(Math.random() * colors.length)];
    piece.style.animationDuration = 2 + Math.random() * 1.5 + "s";
    piece.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 4000);
  }
}

type FieldErrors = Partial<Record<"phone" | "countryCode" | "location", string>>;
type Phase = { kind: "form" } | { kind: "pay"; booking: BookingView; payment: PaymentInfo };

/**
 * Real checkout: creates a PENDING_PAYMENT booking (the seat is held for 15 minutes), then hands over to the
 * payment step. The price shown here is a preview computed from the selected country code; the server
 * recomputes the amount itself when the booking is created.
 */
export function CheckoutModal() {
  const {
    cart,
    closeModal,
    openModal,
    clearCart,
    countryIso,
    setCountryIso,
    countryDial,
    refreshWebinar,
  } = useUI();
  const { data: session } = useSession();
  const requireSession = useRequireSession();
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "form" });

  const priced = priceCart(cart, countryDial);
  const total = priced.total;
  const inr = total?.currency === "INR";
  const accountName = session?.user?.name ?? "";
  const accountEmail = session?.user?.email ?? "";

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const item = cart.find((i) => i.productId === "webinar");
    if (!item || busy) return;
    const phone = String(new FormData(e.currentTarget).get("phone") ?? "").trim();
    setErrors({});
    setFormError("");
    // Last check before booking: the session may have expired while the form was open.
    if (!(await requireSession(WEBINAR_RESERVE_PATH))) return;
    setBusy(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          phone,
          countryCode: countryDial,
          location,
          sessionId: item.sessionId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        booking?: BookingView;
        payment?: PaymentInfo | null;
        error?: { code: string; message: string; fields?: FieldErrors };
      };
      if (!res.ok || !data.ok || !data.booking) {
        setErrors(data.error?.fields ?? {});
        setFormError(
          data.error?.fields
            ? ""
            : (data.error?.message ?? "Something went wrong. Please try again."),
        );
        if (data.error?.code === "sold_out") void refreshWebinar();
        setBusy(false);
        return;
      }
      if (!data.payment) {
        setFormError("This booking can no longer be paid. Please start again.");
        setBusy(false);
        return;
      }
      setPhase({ kind: "pay", booking: data.booking, payment: data.payment });
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  };

  const onConfirmed = () => {
    clearCart();
    void refreshWebinar();
    openModal({ kind: "success", name: accountName || accountEmail, email: accountEmail });
    fireConfetti();
  };

  return (
    <>
      <button className="icon-btn close-x" onClick={closeModal} aria-label="Close" data-autofocus>
        <CloseIcon />
      </button>
      {phase.kind === "pay" && phase.payment.mode === "razorpay" ? (
        <RazorpayPayment
          booking={phase.booking}
          payment={phase.payment}
          name={accountName}
          email={accountEmail}
          onConfirmed={onConfirmed}
          onRetry={() => {
            setPhase({ kind: "form" });
            void refreshWebinar();
          }}
        />
      ) : phase.kind === "pay" ? (
        <SimulatedPayment
          booking={phase.booking}
          payment={phase.payment}
          onConfirmed={onConfirmed}
          onRetry={() => {
            setPhase({ kind: "form" });
            void refreshWebinar();
          }}
        />
      ) : (
        <>
          <h3>Order summary</h3>
          <p style={{ marginBottom: 6 }}>Review before payment.</p>
          {priced.lines.map(({ item, amount }) => (
            <div className="order-line" key={item.cartId}>
              <span>
                {item.title}
                <small>{item.meta}</small>
              </span>
              <span>{formatMinor(amount.currency, amount.baseMinor)}</span>
            </div>
          ))}
          {total && (
            <div className="order-line">
              <span>{inr ? "GST (18%)" : "GST"}</span>
              <span>{inr ? formatMinor("INR", total.gstMinor) : "None"}</span>
            </div>
          )}
          <div className="order-total">
            <span>Total{total ? ` (${total.currency})` : ""}</span>
            <span data-testid="checkout-total">
              {total ? formatMinor(total.currency, total.totalMinor) : ""}
            </span>
          </div>
          <form onSubmit={onSubmit} noValidate={false}>
            {formError && (
              <p className="auth-error auth-error-form" role="alert">
                {formError}
              </p>
            )}
            <div className="checkout-fields">
              <label htmlFor="checkoutName">
                Full name
                <input
                  id="checkoutName"
                  name="name"
                  value={accountName}
                  readOnly
                  aria-readonly="true"
                />
              </label>
              <label htmlFor="checkoutEmail">
                Email address
                <input
                  id="checkoutEmail"
                  name="email"
                  type="email"
                  value={accountEmail}
                  readOnly
                  aria-readonly="true"
                />
              </label>
              <p className="checkout-note">
                Your booking confirmation will be sent to this email, the one on your account.
              </p>
              <div className="checkout-field">
                <label htmlFor="checkoutPhone">Phone number</label>
                <div className="phone-row">
                  <select
                    id="checkoutCountry"
                    name="countryIso"
                    aria-label="Country calling code"
                    value={countryIso}
                    onChange={(e) => setCountryIso(e.target.value)}
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.iso} value={c.iso}>
                        {c.dial} {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    id="checkoutPhone"
                    name="phone"
                    type="tel"
                    autoComplete="tel-national"
                    inputMode="tel"
                    required
                    maxLength={20}
                    pattern={String.raw`[0-9\(\)\s\-]{6,20}`}
                    title="Enter the phone number without the country code"
                  />
                </div>
                {(errors.phone || errors.countryCode) && (
                  <p className="auth-error" role="alert">
                    {errors.phone ?? errors.countryCode}
                  </p>
                )}
              </div>
              <label htmlFor="checkoutLocation">
                Location
                <input
                  id="checkoutLocation"
                  name="location"
                  autoComplete="address-level2"
                  placeholder="City, State / Country"
                  required
                  maxLength={100}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
                {errors.location && (
                  <span className="auth-error" role="alert">
                    {errors.location}
                  </span>
                )}
              </label>
            </div>
            <button
              className="btn btn-primary btn-block"
              style={{ marginTop: 18 }}
              type="submit"
              disabled={busy || !cart.length}
            >
              {busy
                ? "Reserving your seat…"
                : total
                  ? `Continue to payment · ${formatMinor(total.currency, total.totalMinor)}`
                  : "Continue to payment"}
            </button>
          </form>
          <p style={{ fontSize: ".76rem", textAlign: "center", margin: "12px 0 0" }}>
            Your seat is held for 15 minutes while you pay.
          </p>
        </>
      )}
    </>
  );
}

export function SuccessModal({ name, email }: { name: string; email: string }) {
  const { closeModal, closeCart } = useUI();
  return (
    <>
      <button className="icon-btn close-x" onClick={closeModal} aria-label="Close">
        <CloseIcon />
      </button>
      <div className="pay-success">
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="32" r="30" fill="var(--forest)" />
          <path
            d="M20 33l8 8 16-18"
            stroke="var(--on-forest)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <h3>Booking confirmed</h3>
        <p>
          {`Thanks, ${name}. Your seat is confirmed. A confirmation has been sent to ${email}. You can see it any time under My bookings.`}
        </p>
        <button
          className="btn btn-primary btn-block"
          data-autofocus
          onClick={() => {
            closeModal();
            closeCart();
          }}
        >
          Done
        </button>
      </div>
    </>
  );
}
