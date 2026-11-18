"use client";

import { useEffect, useState } from "react";
import { useUI } from "@/lib/ui-context";
import { BrandMark, CartIcon, MenuIcon } from "./Icons";

const NAV = [
  { id: "how-it-works", label: "How It Works" },
  { id: "trainings", label: "Trainings" },
  { id: "offline", label: "Offline Workshop" },
  { id: "webinar", label: "Webinar" },
  { id: "trainees", label: "Trainees" },
  { id: "programs", label: "Projects" },
  { id: "reviews", label: "Reviews" },
];
const SPY_IDS = [
  "how-it-works",
  "trainings",
  "offline",
  "webinar",
  "trainees",
  "programs",
  "reviews",
];

export function Header() {
  const { cart, openCart, bump } = useUI();
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const spy = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)),
      { rootMargin: "-40% 0px -50% 0px", threshold: 0 },
    );
    SPY_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) spy.observe(el);
    });
    return () => spy.disconnect();
  }, []);

  return (
    <header className="site">
      <div className="wrap nav-row">
        <a href="#top" className="brand">
          <BrandMark />
          <span>DIY Forests</span>
        </a>
        {/* #how-it-works is a placeholder section added after the reference (see HowItWorks). */}
        <nav className="nav-links" aria-label="Primary">
          {NAV.map((n) => (
            <a key={n.id} href={`#${n.id}`} className={active === n.id ? "active" : undefined}>
              {n.label}
            </a>
          ))}
        </nav>
        <div className="nav-right">
          <button
            key={bump}
            className={`icon-toggle cart-btn${bump ? " bump" : ""}`}
            onClick={openCart}
            aria-label="Open cart"
            style={{ width: "auto", padding: "0 14px 0 12px", borderRadius: 22, gap: 6 }}
          >
            <CartIcon wheels width={19} height={19} style={{ position: "static" }} />
            <span style={{ fontSize: 14, fontWeight: 600 }}>Cart</span>
            <span
              className="cart-badge"
              style={{ display: cart.length ? "flex" : "none", position: "static", marginLeft: 2 }}
            >
              {cart.length}
            </span>
          </button>
          <button
            className="hamburger"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls="mobileMenu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <MenuIcon />
          </button>
        </div>
      </div>
      <div className={`mobile-menu${menuOpen ? " open" : ""}`} id="mobileMenu">
        {NAV.map((n) => (
          <a key={n.id} href={`#${n.id}`} onClick={() => setMenuOpen(false)}>
            {n.label}
          </a>
        ))}
      </div>
    </header>
  );
}
