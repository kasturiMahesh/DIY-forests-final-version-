"use client";

import Image from "next/image";
import { VIDEOS } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";
import { PlayIcon } from "../Icons";

/** Webinar-page trailer. Opens the shared video modal, which shows the email gate first. */
export function WebinarTrailer() {
  const { openModal } = useUI();
  // TODO: replace with API call in backend pass
  const trailer = VIDEOS.find((v) => v.featured) ?? VIDEOS[0];
  return (
    <button
      type="button"
      className="video-thumb video-thumb-featured"
      aria-label={`Play video: ${trailer.title}`}
      onClick={(e) => openModal({ kind: "video", video: trailer }, e.currentTarget)}
    >
      <Image
        src={`/images/videos/${trailer.id}.webp`}
        alt=""
        width={960}
        height={540}
        priority
        sizes="(max-width: 760px) 100vw, 560px"
      />
      <span className="video-play" aria-hidden="true">
        <PlayIcon />
      </span>
      {trailer.durationLabel && <span className="video-duration">{trailer.durationLabel}</span>}
    </button>
  );
}
