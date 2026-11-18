"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { addDays, fmtRange, money, nextWeekdayDates } from "@/lib/format";
import { OFFLINE_WORKSHOP } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";
import { CartIcon, CloseIcon } from "../Icons";

/** Batch picker (Saturdays, 3 weeks apart). Selection is local state only. */
export function OfflineModal() {
  const { addToCart, closeModal } = useUI();
  // TODO: replace with API call in backend pass
  const w = OFFLINE_WORKSHOP;
  const batches = useMemo(() => nextWeekdayDates(6, 6, 3), []);
  const [selected, setSelected] = useState<number | null>(null);

  return (
    <>
      <button className="icon-btn close-x" onClick={closeModal} aria-label="Close" data-autofocus>
        <CloseIcon />
      </button>
      <div style={{ borderRadius: 14, overflow: "hidden", marginBottom: 16 }}>
        <Image src={w.image} alt={w.imageAlt} width={1024} height={768} sizes="460px" />
      </div>
      <h3>Offline Workshop</h3>
      <p>Pick the 5-day batch that works for you. Food and accommodation are included.</p>
      <p style={{ fontSize: ".82rem", fontWeight: 600, color: "var(--ink)", marginBottom: 6 }}>
        Choose your batch
      </p>
      <div className="date-chip-grid">
        {batches.map((d, i) => (
          <button
            key={i}
            className={`chip-date${selected === i ? " is-selected" : ""}`}
            aria-pressed={selected === i}
            onClick={() => setSelected(i)}
          >
            {fmtRange(d, addDays(d, 4))}
            <small>5 days</small>
          </button>
        ))}
      </div>
      <button
        className="btn btn-primary btn-block"
        disabled={selected === null}
        onClick={() => {
          if (selected === null) return;
          const d = batches[selected];
          addToCart({
            title: "Offline Workshop",
            price: w.price,
            currency: "INR",
            meta: `${fmtRange(d, addDays(d, 4))} · in person`,
            art: { src: w.image, alt: w.imageAlt },
          });
          closeModal();
        }}
      >
        {selected === null ? (
          "Select a batch to continue"
        ) : (
          <>
            <CartIcon /> Add to cart — {money(w.price)}
          </>
        )}
      </button>
    </>
  );
}
