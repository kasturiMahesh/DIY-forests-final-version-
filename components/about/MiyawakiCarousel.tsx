"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { MiyawakiSlide } from "@/lib/miyawaki-content";
import { prefersReducedMotion, useDragScroll } from "@/lib/use-drag-scroll";
import { ChevronLeft, ChevronRight } from "../Icons";

/**
 * One-slide-at-a-time photo carousel. Same mechanics and control styling as the Projects/Trainee
 * carousels (scroll-snap track, mouse drag, Prev/Next, dots), plus arrow-key support, carousel/slide
 * ARIA roles and a polite live region. Each slide shows its own licence attribution as a caption,
 * which the Creative Commons licences require.
 */
export function MiyawakiCarousel({ slides }: { slides: MiyawakiSlide[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [announce, setAnnounce] = useState("");
  const last = slides.length - 1;
  useDragScroll(trackRef);

  const current = useCallback(() => {
    const t = trackRef.current;
    if (!t || !t.clientWidth) return 0;
    return Math.min(last, Math.max(0, Math.round(t.scrollLeft / t.clientWidth)));
  }, [last]);

  useEffect(() => {
    const t = trackRef.current;
    if (!t) return;
    const onScroll = () => window.requestAnimationFrame(() => setIndex(current()));
    t.addEventListener("scroll", onScroll);
    return () => t.removeEventListener("scroll", onScroll);
  }, [current]);

  // Announce slide changes politely (not on first render).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setAnnounce(`Slide ${index + 1} of ${slides.length}: ${slides[index].caption}`);
  }, [index, slides]);

  const goTo = (i: number) => {
    const t = trackRef.current;
    if (!t) return;
    const next = Math.min(last, Math.max(0, i));
    t.scrollTo({
      left: next * t.clientWidth,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    setIndex(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(index - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      goTo(0);
    } else if (e.key === "End") {
      e.preventDefault();
      goTo(last);
    }
  };

  return (
    <div
      className="carousel-shell mc"
      role="region"
      aria-roledescription="carousel"
      aria-label="Photographs of Dr. Akira Miyawaki and of Miyawaki Method forests"
      onKeyDown={onKeyDown}
    >
      <div
        className="mc-track"
        ref={trackRef}
        tabIndex={0}
        aria-label="Slides: use the left and right arrow keys"
      >
        {slides.map((s, i) => (
          <figure
            className="mc-slide"
            key={s.src}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}`}
          >
            <div className={`mc-frame mc-${s.fit}`}>
              {s.fit === "native" ? (
                <Image
                  src={s.src}
                  alt={s.alt}
                  width={s.width}
                  height={s.height}
                  draggable={false}
                  style={{ width: s.width, height: s.height }}
                />
              ) : (
                <Image
                  src={s.src}
                  alt={s.alt}
                  fill
                  priority={i === 0}
                  draggable={false}
                  sizes="(max-width: 1180px) 100vw, 1100px"
                  style={{ objectPosition: s.position }}
                />
              )}
              {s.credit && (
                <span className="mc-credit">
                  Photo: {s.credit.author} ·{" "}
                  <a href={s.credit.licenseUrl} target="_blank" rel="noopener noreferrer">
                    {s.credit.license}
                  </a>{" "}
                  ·{" "}
                  <a href={s.credit.sourceUrl} target="_blank" rel="noopener noreferrer">
                    via Wikimedia Commons
                  </a>
                  {s.credit.note ? ` · ${s.credit.note}` : ""}
                </span>
              )}
            </div>
            <figcaption className="mc-caption">
              <span className="mc-caption-text">
                {s.illustrative && <strong className="mc-tag">Illustrative · </strong>}
                {s.caption}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>

      <div className="carousel-controls">
        <div className="carousel-dots" role="group" aria-label="Choose a slide">
          {slides.map((s, i) => (
            <button
              key={s.src}
              type="button"
              className={i === index ? "is-active" : ""}
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === index}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
        <div className="carousel-nav">
          <button
            type="button"
            aria-label="Previous slide"
            onClick={() => goTo(index - 1)}
            disabled={index === 0}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label="Next slide"
            onClick={() => goTo(index + 1)}
            disabled={index === last}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>
    </div>
  );
}
