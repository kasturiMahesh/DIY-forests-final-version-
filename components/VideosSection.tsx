"use client";

import Image from "next/image";
import { useRef, useState, type KeyboardEvent } from "react";
import { LANGUAGES, VIDEO_LIBRARY } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";
import type { LanguageCode, Video } from "@/lib/types";
import { PlayIcon } from "./Icons";

/**
 * Videos section: language tabs at section level, then the featured video (Ch:1, two columns, same
 * pattern as TrainerProfile) and the grid of Ch:2 to Ch:11 for the selected language.
 */
export function VideosSection() {
  const { openModal, closeModal, modal } = useUI();
  const [lang, setLang] = useState<LanguageCode>("en"); // plain session state; could be persisted later
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // TODO: replace with API call in backend pass
  const [featured, ...chapters] = VIDEO_LIBRARY[lang]; // Ch:1 featured, Ch:2-11 in the grid

  const select = (code: LanguageCode) => {
    setLang(code);
    // Never leave a modal open showing the previous language's video.
    if (modal?.kind === "video") closeModal();
  };

  // Standard tablist keyboard pattern: arrows / Home / End move and select (the swap is instant).
  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = LANGUAGES.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (e.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    select(LANGUAGES[next].code);
    tabRefs.current[next]?.focus();
  };

  const open = (video: Video, trigger: HTMLElement) => openModal({ kind: "video", video }, trigger);

  return (
    <section id="videos" aria-labelledby="videos-heading">
      <div className="wrap">
        <div className="section-head">
          <div>
            <h2 id="videos-heading">Forest Creation Tutorials</h2>
            <p className="videos-intro">
              Watch the series chapter by chapter, from forest survey to growth monitoring.
            </p>
            {/* Language switcher: a property of the whole section, so it lives in the section header. */}
            <div className="lang-tabs" role="tablist" aria-label="Video language">
              {LANGUAGES.map((l, i) => {
                const active = l.code === lang;
                return (
                  <button
                    key={l.code}
                    ref={(el) => {
                      tabRefs.current[i] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`lang-tab-${l.code}`}
                    aria-selected={active}
                    aria-controls="videos-panel"
                    tabIndex={active ? 0 : -1}
                    lang={l.code}
                    className={`lang-tab${active ? " is-active" : ""}`}
                    onClick={() => select(l.code)}
                    onKeyDown={(e) => onTabKeyDown(e, i)}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          key={lang}
          role="tabpanel"
          id="videos-panel"
          aria-labelledby={`lang-tab-${lang}`}
          className="video-panel"
        >
          <div className="founder-grid video-feature" id="chapter-1">
            <div className="founder-media">
              {/* The same card as the chapters below (thumbnail, then the title), with a larger play button. */}
              <button
                type="button"
                className="video-card"
                aria-label={`Play video: ${featured.title}`}
                onClick={(e) => open(featured, e.currentTarget)}
              >
                <span className="video-thumb video-thumb-featured">
                  <Image
                    src={`/images/videos/${featured.id}.webp`}
                    alt=""
                    width={960}
                    height={540}
                    sizes="(max-width: 820px) 100vw, 560px"
                  />
                  <span className="video-play" aria-hidden="true">
                    <PlayIcon />
                  </span>
                  {featured.durationLabel && (
                    <span className="video-duration">{featured.durationLabel}</span>
                  )}
                </span>
                <span className="video-title">{featured.title}</span>
              </button>
            </div>

            <div className="founder-card">
              <div className="story-label">WATCH THE SERIES</div>
              <h3 className="video-feature-title">See how a forest comes to life.</h3>
              <div className="story-copy">
                <p>
                  A step-by-step video series on creating a dense native forest, from site survey
                  through to growth monitoring. It covers survey, design, planting and maintenance.
                </p>
              </div>
            </div>
          </div>

          <ul className="video-grid" id="video-chapters" aria-label="All chapters">
            {chapters.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className="video-card"
                  aria-label={`Play video: ${v.title}`}
                  onClick={(e) => open(v, e.currentTarget)}
                >
                  <span className="video-thumb">
                    <Image
                      src={`/images/videos/${v.id}.webp`}
                      alt=""
                      width={640}
                      height={360}
                      sizes="(max-width: 600px) 100vw, (max-width: 960px) 50vw, 360px"
                    />
                    <span className="video-play" aria-hidden="true">
                      <PlayIcon />
                    </span>
                    {v.durationLabel && <span className="video-duration">{v.durationLabel}</span>}
                  </span>
                  <span className="video-title">{v.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
