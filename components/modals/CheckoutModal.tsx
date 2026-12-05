"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { COUNTRY_CODES, DEFAULT_COUNTRY_ISO } from "@/lib/country-codes";
import { cartTotals, formatCartTotals, money } from "@/lib/format";
import { prefersReducedMotion } from "@/lib/use-drag-scroll";
import { useUI } from "@/lib/ui-context";
import { CloseIcon, PAY_ICONS } from "../Icons";

const PAY_METHODS = [
  { id: "upi", label: "UPI" },
  { id: "card", label: "Card" },
  { id: "netbanking", label: "Netbanking" },
] as const;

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

/** Demo-only order summary. No payment, no network call, nothing persisted. */
export function CheckoutModal() {
  const { cart, closeModal, openModal } = useUI();
  const [pay, setPay] = useState<string>("upi");
  // Demo only: kept in local state, never sent anywhere.
  const [location, setLocation] = useState("");
  const [countryIso, setCountryIso] = useState(DEFAULT_COUNTRY_ISO);
  const [processing, setProcessing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const totals = cartTotals(cart);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    setProcessing(true);
    // TODO: replace with API call in backend pass (create order / payment intent)
    timer.current = setTimeout(() => {
      openModal({ kind: "success", name, itemCount: cart.length });
      fireConfetti();
    }, 900);
  };

  return (
    <>
      <button className="icon-btn close-x" onClick={closeModal} aria-label="Close" data-autofocus>
        <CloseIcon />
      </button>
      <h3>Order summary</h3>
      <p style={{ marginBottom: 6 }}>Review before payment.</p>
      {cart.map((item) => (
        <div className="order-line" key={item.cartId}>
          <span>
            {item.title}
            <small>{item.meta}</small>
          </span>
          <span>{money(item.price, item.currency)}</span>
        </div>
      ))}
      {totals.map((g) => (
        <div className="order-line" key={g.currency}>
          <span>GST (18%){totals.length > 1 ? ` (${g.currency})` : ""}</span>
          <span>{money(g.gst, g.currency)}</span>
        </div>
      ))}
      <div className="order-total">
        <span>Total</span>
        <span>{formatCartTotals(totals, "total")}</span>
      </div>
      <form onSubmit={onSubmit}>
        <div className="checkout-fields">
          <label htmlFor="checkoutName">
            Full name
            <input id="checkoutName" name="name" autoComplete="name" required maxLength={100} />
          </label>
          <label htmlFor="checkoutEmail">
            Email address
            <input
              id="checkoutEmail"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
            />
          </label>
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
                pattern={String.raw`[0-9\(\)\s\-]{7,20}`}
                title="Enter the phone number without the country code"
              />
            </div>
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
          </label>
        </div>
        <p
          style={{ fontSize: ".82rem", fontWeight: 600, color: "var(--ink)", margin: "16px 0 4px" }}
        >
          Payment method
        </p>
        <div className="pay-methods" role="group" aria-label="Payment method">
          {PAY_METHODS.map((m) => (
            <button
              type="button"
              key={m.id}
              className={`pay-chip${pay === m.id ? " is-selected" : ""}`}
              aria-pressed={pay === m.id}
              onClick={() => setPay(m.id)}
            >
              {PAY_ICONS[m.id]}
              {m.label}
            </button>
          ))}
        </div>
        <button
          className="btn btn-primary btn-block"
          style={{ marginTop: 18 }}
          type="submit"
          disabled={processing}
        >
          {processing ? "Processing…" : "Complete demo booking"}
        </button>
      </form>
      <p style={{ fontSize: ".76rem", textAlign: "center", margin: "12px 0 0" }}>
        Demo only: no real payment or booking is processed.
      </p>
    </>
  );
}

export function SuccessModal({ name, itemCount }: { name: string; itemCount: number }) {
  const { closeModal, closeCart, clearCart } = useUI();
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
        <h3>Demo booking complete</h3>
        <p>
          {`Thanks, ${name}. Your demo checkout includes ${itemCount} item${itemCount > 1 ? "s" : ""}. No payment was taken and no booking was submitted.`}
        </p>
        <button
          className="btn btn-primary btn-block"
          data-autofocus
          onClick={() => {
            clearCart();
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
