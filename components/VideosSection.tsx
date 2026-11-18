"use client";

import Image from "next/image";
import { VIDEOS } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";
import type { Video } from "@/lib/types";
import { PlayIcon } from "./Icons";

/** Featured trailer (two columns, same pattern as TrainerProfile) + grid of the remaining chapters. */
export function VideosSection() {
  const { openModal } = useUI();
  // TODO: replace with API call in backend pass
  const featured = VIDEOS.find((v) => v.featured) ?? VIDEOS[0];
  const chapters = VIDEOS.filter((v) => v.id !== featured.id);

  const open = (video: Video, trigger: HTMLElement) => openModal({ kind: "video", video }, trigger);

  return (
    <section id="videos" aria-labelledby="videos-heading">
      <div className="wrap">
        <div className="section-head">
          <div>
            <span className="section-tag">Video series</span>
            <h2 id="videos-heading">Forest Creation Tutorials</h2>
            <p className="videos-intro">
              Watch the series chapter by chapter, from forest survey to growth monitoring.
            </p>
          </div>
        </div>

        <div className="founder-grid video-feature">
          <div className="founder-media">
            <button
              type="button"
              className="video-thumb video-thumb-featured"
              aria-label={`Play video: ${featured.title}`}
              onClick={(e) => open(featured, e.currentTarget)}
            >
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
            <div className="founder-cta">
              <a className="btn btn-primary" href="#video-chapters">
                Watch all chapters
              </a>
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
    </section>
  );
}
