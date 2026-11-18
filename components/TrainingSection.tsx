"use client";

import Image from "next/image";
import { useState } from "react";
import { money } from "@/lib/format";
import { TRAININGS } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";
import { ChevronLeft, ChevronRight } from "./Icons";
import { WorkshopSection } from "./WorkshopSection";

function FeaturedTraining() {
  const { openModal } = useUI();
  // TODO: replace with API call in backend pass
  const t = TRAININGS.find((x) => x.id === "indepth")!;
  const images = t.images ?? [{ src: t.image, alt: t.imageAlt }];
  const [index, setIndex] = useState(0);
  const go = (i: number) => setIndex((i + images.length) % images.length);
  const current = images[index];

  return (
    <div className="featured-training" id="trainingGrid">
      <div className="course-gallery" role="group" aria-label="In-depth Training images">
        <Image
          src={current.src}
          alt={current.alt}
          fill
          priority
          sizes="(max-width: 680px) 100vw, 560px"
        />
        <div className="course-gallery-controls">
          <button
            className="course-gallery-arrow"
            aria-label="Previous image"
            disabled={images.length < 2}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft strokeWidth={1.8} />
          </button>
          <div className="course-gallery-dots" role="group" aria-label="Image pagination">
            {images.map((_, i) => (
              <button
                key={i}
                className={`course-gallery-dot${i === index ? " is-active" : ""}`}
                aria-label={`Show image ${i + 1}`}
                aria-current={i === index}
                onClick={() => go(i)}
              />
            ))}
          </div>
          <button
            className="course-gallery-arrow"
            aria-label="Next image"
            disabled={images.length < 2}
            onClick={() => go(index + 1)}
          >
            <ChevronRight strokeWidth={1.8} />
          </button>
        </div>
      </div>
      <div className="course-content">
        <h3>{t.title}</h3>
        <p className="course-intro">
          A complete live training to understand the method and learn how to create a native forest
          from start to finish.
        </p>
        <p className="course-description">{t.tagline}</p>
        <div className="course-facts">
          <span>{t.duration}</span>
          <span>Live online · Friday evenings</span>
        </div>
        <p className="course-suitable">
          <strong>Suitable for</strong>
          {t.audience}
        </p>
        <p className="course-price">{money(t.price, t.currency)}</p>
        <div className="course-actions">
          <button
            className="btn btn-outline"
            onClick={(e) => openModal({ kind: "training", training: t }, e.currentTarget)}
          >
            View details
          </button>
          <button
            className="btn btn-primary"
            onClick={(e) => openModal({ kind: "training", training: t }, e.currentTarget)}
          >
            Choose a Friday
          </button>
        </div>
      </div>
    </div>
  );
}

export function TrainingSection() {
  return (
    <section id="trainings">
      <div className="wrap">
        <FeaturedTraining />
        <WorkshopSection />
      </div>
    </section>
  );
}
