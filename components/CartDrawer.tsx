"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { WEBINAR_RESERVE_PATH } from "@/lib/auth-routes";
import { useRequireSession } from "@/lib/use-require-session";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { priceCart } from "@/lib/cart-pricing";
import { formatMinor } from "@/lib/pricing";
import { useUI } from "@/lib/ui-context";
import { CartIcon, CloseIcon } from "./Icons";

export function CartDrawer() {
  const { cart, cartOpen, closeCart, removeFromCart, openModal, modal, countryDial } = useUI();
  const priced = priceCart(cart, countryDial);
  const total = priced.total;
  const requireSession = useRequireSession();

  const drawerRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  // Trap Tab inside the drawer while it is open (the checkout modal brings its own trap).
  useFocusTrap(cartOpen && !modal, drawerRef, closeCart);

  // Move focus into the drawer when it opens.
  useEffect(() => {
    if (cartOpen) closeBtnRef.current?.focus({ preventScroll: true });
  }, [cartOpen]);

  return (
    <>
      <div className={`scrim${cartOpen ? " open" : ""}`} onClick={closeCart} aria-hidden="true" />
      <aside
        ref={drawerRef}
        className={`cart-drawer${cartOpen ? " open" : ""}`}
        aria-label="Shopping cart"
        aria-hidden={!cartOpen}
        inert={!cartOpen}
      >
        <div className="cart-head">
          <h3>Your cart</h3>
          <button
            ref={closeBtnRef}
            className="icon-btn"
            onClick={closeCart}
            aria-label="Close cart"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="cart-items">
          {cart.length === 0 ? (
            <div className="cart-empty">
              <CartIcon strokeWidth={1.6} />
              <p style={{ margin: 0 }}>
                Your cart is empty.
                <br />
                Reserve a webinar seat to get started.
              </p>
            </div>
          ) : (
            priced.lines.map(({ item, amount }) => (
              <div className="cart-item" key={item.cartId}>
                <div className="thumb">
                  <Image src={item.art.src} alt={item.art.alt} width={104} height={104} />
                </div>
                <div className="info">
                  <h5>{item.title}</h5>
                  <span>{item.meta}</span>
                  <br />
                  <button
                    className="remove-link"
                    onClick={() => {
                      removeFromCart(item.cartId);
                      // The clicked button disappears; keep focus inside the drawer.
                      closeBtnRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    Remove
                  </button>
                </div>
                <div className="price-col">
                  <span className="price">{formatMinor(amount.currency, amount.baseMinor)}</span>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="cart-summary" style={{ display: cart.length ? "block" : "none" }}>
          <div className="cart-row">
            <span>Subtotal</span>
            <span>{total ? formatMinor(total.currency, total.baseMinor) : ""}</span>
          </div>
          <div className="cart-row">
            <span>{total?.currency === "INR" ? "GST (18%)" : "GST"}</span>
            <span>
              {total
                ? total.currency === "INR"
                  ? formatMinor("INR", total.gstMinor)
                  : "None"
                : ""}
            </span>
          </div>
          <div className="cart-row total">
            <span>Total</span>
            <span className="price">
              {total ? formatMinor(total.currency, total.totalMinor) : ""}
            </span>
          </div>
          <button
            className="btn btn-primary btn-block"
            onClick={async (e) => {
              if (!cart.length) return;
              const trigger = e.currentTarget;
              // Checkout needs an account too (the session may have ended since the seat was reserved).
              if (!(await requireSession(WEBINAR_RESERVE_PATH))) return;
              openModal({ kind: "checkout" }, trigger);
            }}
          >
            Proceed to checkout
          </button>
        </div>
      </aside>
    </>
  );
}
