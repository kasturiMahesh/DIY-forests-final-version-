"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { TRAINEES } from "@/lib/mock-data";
import { prefersReducedMotion, useDragScroll } from "@/lib/use-drag-scroll";
import { useUI } from "@/lib/ui-context";
import { ChevronLeft, ChevronRight } from "./Icons";

export function TraineeCarousel() {
  const { openModal } = useUI();
  // TODO: replace with API call in backend pass
  const trainees = TRAINEES;
  const trackRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [dotActive, setDotActive] = useState(0);
  const lockUntil = useRef(0);
  useDragScroll(trackRef);

  const nearest = useCallback(() => {
    const track = trackRef.current;
    if (!track) return 0;
    // Pinned at the far end of the track: the last card is the current one
    // (otherwise a clamped scroll would leave an earlier card "nearest").
    if (track.scrollLeft >= track.scrollWidth - track.clientWidth - 2 && track.scrollLeft > 0) {
      return track.children.length - 1;
    }
    let closest = 0;
    let distance = Infinity;
    Array.from(track.children).forEach((c, i) => {
      const card = c as HTMLElement;
      const current = Math.abs(card.offsetLeft - track.offsetLeft - track.scrollLeft);
      if (current < distance) {
        distance = current;
        closest = i;
      }
    });
    return closest;
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const onScroll = () =>
      window.requestAnimationFrame(() => {
        // Ignore the scroll events produced by our own smooth scroll; index is already set.
        if (Date.now() < lockUntil.current) return;
        setDotActive(nearest());
      });
    // Our own smooth scroll is over: resume following manual scrolling/dragging.
    const onScrollEnd = () => {
      lockUntil.current = 0;
    };
    track.addEventListener("scroll", onScroll);
    track.addEventListener("scrollend", onScrollEnd);
    return () => {
      track.removeEventListener("scroll", onScroll);
      track.removeEventListener("scrollend", onScrollEnd);
    };
  }, [nearest]);

  const scrollTo = (idx: number) => {
    const track = trackRef.current;
    const card = track?.children[idx] as HTMLElement | undefined;
    if (!track || !card) return;
    lockUntil.current = Date.now() + 800;
    track.scrollTo({
      left: card.offsetLeft - track.offsetLeft,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    setSelected(idx);
    setDotActive(idx);
  };

  return (
    <section id="trainees">
      <div className="wrap">
        <div className="section-head">
          <div>
            <h2>Featured Forest Makers</h2>
          </div>
        </div>
        <p className="trainee-note">People who learned from us and made their own forests.</p>
        <div className="carousel-shell">
          <div className="trainee-track" ref={trackRef} role="group" aria-label="Trainee profiles">
            {trainees.map((t, idx) => {
              const location =
                t.project ?? (t.city ? t.city + (t.country ? ", " + t.country : "") : "");
              return (
                <button
                  key={t.name}
                  type="button"
                  className={`trainee-card${idx === selected ? " is-selected" : ""}`}
                  aria-pressed={idx === selected}
                  aria-label={`View profile: ${t.name}`}
                  onClick={(e) => {
                    const card = e.currentTarget;
                    setSelected(idx);
                    setDotActive(idx);
                    card.scrollIntoView({
                      behavior: prefersReducedMotion() ? "auto" : "smooth",
                      block: "nearest",
                      inline: "nearest",
                    });
                    openModal({ kind: "trainee", trainee: t }, card);
                  }}
                >
                  <div className="trainee-photo">
                    <Image
                      src={t.image}
                      alt={t.imageAlt ?? `Sample profile photo for ${t.name}`}
                      width={700}
                      height={525}
                      sizes="300px"
                      draggable={false} // a mouse drag on the photo scrolls the track (no native image drag)
                    />
                    {t.demo && <span className="demo-label">DEMO PROFILE · SAMPLE PHOTO</span>}
                  </div>
                  <div className="trainee-body">
                    <h3>{t.name}</h3>
                    <p className="trainee-location">{location}</p>
                    <p className="trainee-role">{t.type ?? t.role}</p>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="carousel-controls trainee-controls">
            <div className="carousel-dots" role="group" aria-label="Choose a trainee">
              {trainees.map((t, idx) => (
                <button
                  key={t.name}
                  type="button"
                  className={idx === dotActive ? "is-active" : ""}
                  aria-label={`Show trainee ${idx + 1}: ${t.name}`}
                  aria-current={idx === dotActive}
                  onClick={() => scrollTo(idx)}
                />
              ))}
            </div>
            <div className="carousel-nav">
              <button
                className="trainee-nav-btn"
                aria-label="Previous trainee"
                onClick={() => scrollTo(Math.max(0, dotActive - 1))}
              >
                <ChevronLeft />
                <span>Previous</span>
              </button>
              <button
                className="trainee-nav-btn"
                aria-label="Next trainee"
                onClick={() => scrollTo(Math.min(trainees.length - 1, dotActive + 1))}
              >
                <span>Next</span>
                <ChevronRight />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
