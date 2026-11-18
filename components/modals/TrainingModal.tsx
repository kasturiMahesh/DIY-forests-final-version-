"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { fmtShort, money, nextWeekdayDates } from "@/lib/format";
import type { Training } from "@/lib/types";
import { useUI } from "@/lib/ui-context";
import { CartIcon, CheckIcon, CloseIcon } from "../Icons";

const subhead = {
  fontSize: ".82rem",
  fontWeight: 600,
  color: "var(--ink)",
  marginBottom: 6,
} as const;

/** "Choose a Friday" picker. Selection is local state only; Add to cart pushes to the client-side cart. */
export function TrainingModal({ training: t }: { training: Training }) {
  const { addToCart, closeModal } = useUI();
  const fridays = useMemo(() => nextWeekdayDates(5, 6, 1), []);
  const [selected, setSelected] = useState<number | null>(null);

  return (
    <>
      <button className="icon-btn close-x" onClick={closeModal} aria-label="Close" data-autofocus>
        <CloseIcon />
      </button>
      <div style={{ borderRadius: 14, overflow: "hidden", marginBottom: 16 }}>
        <Image src={t.image} alt={t.imageAlt} width={1006} height={1041} sizes="460px" />
      </div>
      <h3>{t.title}</h3>
      <p>{t.tagline}</p>
      <p style={{ fontSize: ".85rem" }}>
        <strong>Suitable for:</strong> {t.audience}
      </p>
      <p style={subhead}>What you’ll learn</p>
      <ul className="includes-list" style={{ marginBottom: 16 }}>
        {t.learn.map((l) => (
          <li key={l}>
            <CheckIcon />
            <span>{l}</span>
          </li>
        ))}
      </ul>
      <p style={subhead}>What’s included</p>
      <ul className="includes-list" style={{ marginBottom: 18 }}>
        {t.includes.map((l) => (
          <li key={l}>
            <CheckIcon />
            <span>{l}</span>
          </li>
        ))}
      </ul>
      <p style={subhead}>Choose your Friday evening session</p>
      <div className="date-chip-grid">
        {fridays.map((d, i) => (
          <button
            key={i}
            className={`chip-date${selected === i ? " is-selected" : ""}`}
            aria-pressed={selected === i}
            onClick={() => setSelected(i)}
          >
            {fmtShort(d)}
            <small>{t.sessionTime}</small>
          </button>
        ))}
      </div>
      <button
        className="btn btn-primary btn-block"
        disabled={selected === null}
        onClick={() => {
          if (selected === null) return;
          addToCart({
            title: t.title,
            price: t.price,
            currency: t.currency ?? "INR",
            meta: `${t.duration} · ${fmtShort(fridays[selected])} · ${t.sessionTime}`,
            art: { src: t.image, alt: t.imageAlt },
          });
          closeModal();
        }}
      >
        {selected === null ? (
          "Select a date to continue"
        ) : (
          <>
            <CartIcon /> Add to cart — {money(t.price, t.currency)}
          </>
        )}
      </button>
    </>
  );
}
