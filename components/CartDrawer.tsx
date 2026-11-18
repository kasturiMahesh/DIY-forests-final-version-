"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { cartTotals, formatCartTotals, money } from "@/lib/format";
import { useUI } from "@/lib/ui-context";
import { CartIcon, CloseIcon } from "./Icons";

export function CartDrawer() {
  const { cart, cartOpen, closeCart, removeFromCart, openModal, modal } = useUI();
  const totals = cartTotals(cart);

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
            cart.map((item) => (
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
                  <span className="price">{money(item.price, item.currency)}</span>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="cart-summary" style={{ display: cart.length ? "block" : "none" }}>
          <div className="cart-row">
            <span>Subtotal</span>
            <span>{formatCartTotals(totals, "subtotal")}</span>
          </div>
          <div className="cart-row">
            <span>GST (18%)</span>
            <span>{formatCartTotals(totals, "gst")}</span>
          </div>
          <div className="cart-row total">
            <span>Total</span>
            <span className="price">{formatCartTotals(totals, "total")}</span>
          </div>
          <button
            className="btn btn-primary btn-block"
            onClick={(e) => cart.length && openModal({ kind: "checkout" }, e.currentTarget)}
          >
            Proceed to checkout
          </button>
        </div>
      </aside>
    </>
  );
}
