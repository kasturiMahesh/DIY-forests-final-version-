"use client";

import { useEffect, useState } from "react";
import { SHOW_FOREST_MAKERS, SHOW_PROJECTS_GALLERY, SHOW_REVIEWS } from "@/lib/section-flags";
import { useUI } from "@/lib/ui-context";
import { useHomePrefix } from "@/lib/use-home-prefix";
import { AccountMenu, MobileAccountLinks } from "./account/AccountMenu";
import { BrandMark, CartIcon, MenuIcon } from "./Icons";

const NAV = [
  { id: "videos", label: "Videos" },
  { id: "webinar", label: "Webinar" },
  ...(SHOW_FOREST_MAKERS ? [{ id: "trainees", label: "Trainees" }] : []),
  ...(SHOW_PROJECTS_GALLERY ? [{ id: "programs", label: "Projects" }] : []),
  ...(SHOW_REVIEWS ? [{ id: "reviews", label: "Reviews" }] : []),
];
const SPY_IDS = NAV.map((n) => n.id);

export function Header() {
  const { cart, openCart, bump } = useUI();
  const home = useHomePrefix();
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
        <a href={`${home}#top`} className="brand">
          <BrandMark />
          <span>DIY Forests</span>
        </a>
        <nav className="nav-links" aria-label="Primary">
          {NAV.map((n) => (
            <a
              key={n.id}
              href={`${home}#${n.id}`}
              className={active === n.id ? "active" : undefined}
            >
              {n.label}
            </a>
          ))}
        </nav>
        <div className="nav-right">
          <AccountMenu />
          <button
            key={bump}
            className={`icon-toggle cart-btn${bump ? " bump" : ""}`}
            onClick={(e) => openCart(e.currentTarget)}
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
          <a key={n.id} href={`${home}#${n.id}`} onClick={() => setMenuOpen(false)}>
            {n.label}
          </a>
        ))}
        <MobileAccountLinks onNavigate={() => setMenuOpen(false)} />
      </div>
    </header>
  );
}
