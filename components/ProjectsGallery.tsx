"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { PROGRAMS } from "@/lib/mock-data";
import { useDragScroll } from "@/lib/use-drag-scroll";
import { ChevronLeft, ChevronRight } from "./Icons";

export function ProjectsGallery() {
  // TODO: replace with API call in backend pass
  const programs = PROGRAMS;
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  useDragScroll(trackRef);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () => {
      const center = track.scrollLeft + track.clientWidth / 2;
      let closest = 0;
      let best = Infinity;
      Array.from(track.children).forEach((c, i) => {
        const s = c as HTMLElement;
        const dist = Math.abs(s.offsetLeft + s.offsetWidth / 2 - center);
        if (dist < best) {
          best = dist;
          closest = i;
        }
      });
      setActive(closest);
    };
    const onScroll = () => window.requestAnimationFrame(update);
    track.addEventListener("scroll", onScroll);
    return () => track.removeEventListener("scroll", onScroll);
  }, []);

  const goTo = (idx: number) => {
    const track = trackRef.current;
    const slide = track?.children[idx] as HTMLElement | undefined;
    if (track && slide) track.scrollTo({ left: slide.offsetLeft - 4, behavior: "smooth" });
  };

  return (
    <section id="programs">
      <div className="wrap">
        <div className="section-head">
          <div>
            <span className="section-tag">Field work</span>
            <h2>What our Trainees Have Created</h2>
          </div>
        </div>
        <div className="carousel-shell">
          <div className="carousel-track overflow-x" ref={trackRef}>
            {programs.map((p) => (
              <div className="program-slide" key={p.title}>
                <div className="program-art">
                  <a href={p.url} target="_blank" rel="noopener noreferrer" draggable={false}>
                    <Image
                      src={p.image}
                      alt={p.imageAlt}
                      width={1024}
                      height={576}
                      sizes="(max-width: 800px) 240px, 320px"
                      draggable={false}
                    />
                  </a>
                </div>
                <div className="program-body">
                  <span className="loc">{p.loc.toUpperCase()}</span>
                  <h3>{p.title}</h3>
                  <p>{p.desc}</p>
                  <a
                    className="program-link"
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    draggable={false}
                  >
                    Read project story
                  </a>
                </div>
              </div>
            ))}
          </div>
          <div className="carousel-controls">
            <div className="carousel-dots">
              {programs.map((p, i) => (
                <button
                  key={p.title}
                  className={i === active ? "is-active" : ""}
                  aria-label={`Go to slide ${i + 1}`}
                  aria-current={i === active}
                  onClick={() => goTo(i)}
                />
              ))}
            </div>
            <div className="carousel-nav">
              <button
                aria-label="Previous"
                onClick={() => trackRef.current?.scrollBy({ left: -340, behavior: "smooth" })}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next"
                onClick={() => trackRef.current?.scrollBy({ left: 340, behavior: "smooth" })}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
