"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/format";
import { OFFLINE_WORKSHOP } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";
import { CheckIcon } from "./Icons";

export function WorkshopSection() {
  const { openModal } = useUI();
  // TODO: replace with API call in backend pass
  const w = OFFLINE_WORKSHOP;
  const [index, setIndex] = useState(0);
  const [ready, setReady] = useState(true);
  const imgRef = useRef<HTMLImageElement>(null);
  const swipeStart = useRef<number | null>(null);

  const show = (i: number) => {
    setIndex((i + w.images.length) % w.images.length);
    setReady(false);
  };
  // Cached images may not re-fire onLoad; mirror the reference's `complete` check.
  useEffect(() => {
    if (imgRef.current?.complete) setReady(true);
  }, [index]);

  const current = w.images[index];

  return (
    <div id="offline" className="offline-feature">
      <div>
        <span className="offline-tag">5-day in-person residency</span>
        <h2>Offline Workshop</h2>
        <p>
          Five full days on the ground with our team — planting, soil work, species selection and
          design, done for real. Food and accommodation are included, so all you bring is yourself.
        </p>
        <ul className="includes-list" style={{ color: "var(--on-forest)" }}>
          {w.includes.map((item) => (
            <li key={item}>
              <CheckIcon />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <div className="offline-price-row">
          <span className="price">{money(w.price)}</span>
          <span className="per">all-inclusive · 5 days</span>
        </div>
        <button
          className="btn btn-ochre"
          id="offlineEnrollBtn"
          onClick={(e) => openModal({ kind: "offline" }, e.currentTarget)}
        >
          Choose your start date
        </button>
      </div>
      <div
        className="offline-art"
        onTouchStart={(e) => {
          swipeStart.current = e.changedTouches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (swipeStart.current === null) return;
          const delta = e.changedTouches[0].clientX - swipeStart.current;
          if (Math.abs(delta) > 40) show(index + (delta < 0 ? 1 : -1));
          swipeStart.current = null;
        }}
      >
        <Image
          ref={imgRef}
          src={current.src}
          alt={current.alt}
          width={1080}
          height={946}
          sizes="(max-width: 860px) 100vw, 520px"
          style={{ opacity: ready ? 1 : 0 }}
          onLoad={() => setReady(true)}
          onError={() => setReady(true)}
        />
        <button
          className="offline-gallery-arrow prev"
          type="button"
          aria-label="Previous workshop image"
          onClick={() => show(index - 1)}
        >
          ←
        </button>
        <button
          className="offline-gallery-arrow next"
          type="button"
          aria-label="Next workshop image"
          onClick={() => show(index + 1)}
        >
          →
        </button>
        <div className="offline-gallery-dots" role="group" aria-label="Choose a workshop image">
          {w.images.map((_, i) => (
            <button
              key={i}
              type="button"
              className={`offline-gallery-dot${i === index ? " is-active" : ""}`}
              aria-label={`Show workshop image ${i + 1}`}
              aria-current={i === index}
              onClick={() => show(i)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
