"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const KEY = "diy-webinar-booking-dismissed";

export function StickyBooking({
  date,
  price,
  reserveUrl,
}: {
  date: string;
  price: string;
  reserveUrl: string;
}) {
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(KEY) === "true") setDismissed(true);
    } catch {}
  }, []);

  useEffect(() => {
    const update = () => {
      const threshold = document.documentElement.scrollHeight * 0.18;
      setVisible(
        !dismissed && window.scrollY > 0 && window.scrollY + window.innerHeight >= threshold,
      );
    };
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [dismissed]);

  return (
    <aside
      className={`sticky-booking${visible ? " is-visible" : ""}`}
      aria-label="Reserve a webinar seat"
      aria-hidden={!visible}
      inert={!visible}
    >
      <div className="sticky-info">
        <span className="sticky-label">LIVE Q&amp;A · {date}</span>
        <span className="sticky-question">Have questions about the Miyawaki Method?</span>
      </div>
      <div className="sticky-action">
        <span className="sticky-price">{price}</span>
        <Link className="wbtn" href={reserveUrl}>
          Reserve My Seat
        </Link>
      </div>
      <button
        className="sticky-close"
        type="button"
        aria-label="Close webinar booking bar"
        onClick={() => {
          setDismissed(true);
          setVisible(false);
          try {
            sessionStorage.setItem(KEY, "true");
          } catch {}
        }}
      >
        ×
      </button>
    </aside>
  );
}
