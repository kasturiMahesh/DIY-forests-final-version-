"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import type { Trainee } from "@/lib/types";
import { useUI } from "@/lib/ui-context";
import { ChevronLeft, ChevronRight, CloseIcon } from "../Icons";

function Gallery({
  id,
  title,
  description,
  images,
  traineeName,
}: {
  id: string;
  title: string;
  description: string;
  images: string[];
  traineeName: string;
}) {
  const [index, setIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  if (!images.length) return null;
  const go = (i: number) => setIndex((i + images.length) % images.length);
  const multi = images.length > 1;
  const alt = multi
    ? `${traineeName} — ${title.toLowerCase()} image ${index + 1}`
    : `${title} image 1`;

  return (
    <section className="trainee-gallery-section" aria-labelledby={`${id}Heading`}>
      <h4 id={`${id}Heading`}>{title}</h4>
      <p>{description}</p>
      <div
        className="trainee-gallery-frame"
        onPointerDown={(e) => {
          if (!multi || e.pointerType !== "touch") return;
          touchStartX.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={(e) => {
          if (touchStartX.current === null) return;
          const d = e.clientX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(d) > 45) go(index + (d < 0 ? 1 : -1));
        }}
        onPointerCancel={() => (touchStartX.current = null)}
      >
        <Image
          src={images[index]}
          alt={alt}
          width={1400}
          height={1050}
          sizes="(max-width: 600px) 90vw, 440px"
        />
      </div>
      {multi && (
        <div className="trainee-gallery-controls">
          <button
            className="trainee-gallery-arrow"
            type="button"
            aria-label="Previous image"
            onClick={() => go(index - 1)}
          >
            <ChevronLeft strokeWidth={1.8} />
          </button>
          <div className="trainee-gallery-pagination">
            <span className="trainee-gallery-count" aria-live="polite">
              {index + 1} / {images.length}
            </span>
            <div className="trainee-gallery-dots" role="group" aria-label={`${title} images`}>
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  className={`trainee-gallery-dot${i === index ? " is-active" : ""}`}
                  aria-label={`Show ${title} image ${i + 1}`}
                  aria-current={i === index}
                  onClick={() => go(i)}
                />
              ))}
            </div>
          </div>
          <button
            className="trainee-gallery-arrow"
            type="button"
            aria-label="Next image"
            onClick={() => go(index + 1)}
          >
            <ChevronRight strokeWidth={1.8} />
          </button>
        </div>
      )}
    </section>
  );
}

export function TraineeProfileModal({ trainee: t }: { trainee: Trainee }) {
  const { closeModal } = useUI();
  // The reference shows a static single before/after pair for Tancy (no controls).
  const staticPair = t.name === "Tancy Arron-Walker";
  const before = (t.beforePlantingImages ?? []).slice(0, staticPair ? 1 : undefined);
  const after = (t.afterPlantingImages ?? []).slice(0, staticPair ? 1 : undefined);
  const hasJourney = before.length > 0 || after.length > 0;

  return (
    <>
      <button
        className="icon-btn close-x"
        type="button"
        aria-label="Close trainee profile"
        onClick={closeModal}
        data-autofocus
      >
        <CloseIcon />
      </button>
      <header className="trainee-profile-head">
        <Image
          className="trainee-profile-photo"
          src={t.image}
          alt={t.imageAlt ?? t.name}
          width={280}
          height={280}
        />
        <div className="trainee-profile-heading">
          <h2>{t.name}</h2>
          <p className="trainee-profile-type">{t.type ?? t.role}</p>
          {t.project && (
            <p className="trainee-profile-project">
              <strong>{t.projectLabel ?? "Project"}:</strong> {t.project}
            </p>
          )}
        </div>
      </header>
      {t.bio && (
        <section className="trainee-project-intro">
          <h3>About {t.name}</h3>
          <p>{t.bio}</p>
        </section>
      )}
      {t.projectIntro && (
        <section className="trainee-project-intro">
          <h3>About the Project</h3>
          <p>{t.projectIntro}</p>
        </section>
      )}
      {hasJourney && (
        <section className="trainee-project-journey" aria-labelledby="traineeJourneyHeading">
          <h3 id="traineeJourneyHeading">Project Journey</h3>
          <div className={`trainee-project-galleries${staticPair ? " static-pair" : ""}`}>
            <Gallery
              id="traineeBefore"
              title="Before Planting"
              description="See the site before the planting work began."
              images={before}
              traineeName={t.name}
            />
            <Gallery
              id="traineeAfter"
              title="After Planting"
              description="See how the site developed after planting."
              images={after}
              traineeName={t.name}
            />
          </div>
        </section>
      )}
      {t.links && t.links.length > 0 && (
        <nav className="trainee-profile-links" aria-label="Trainee links">
          {t.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer">
              {l.label} &rarr;
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
