"use client";

import Image from "next/image";
import type { Video } from "@/lib/types";
import { useUI } from "@/lib/ui-context";
import { PlayIcon } from "../Icons";

// The webinar page keeps its own reference to the English trailer (the Videos section no longer has one).
// TODO: replace with API call in backend pass
const trailer: Video = {
  id: "video-1",
  youtubeId: "8xEZv7Pbes0",
  title: "Trailer | Forest Creation Tutorials | English",
  durationLabel: "0:24",
};

/** Webinar-page trailer. Opens the shared video modal, which shows the email gate first. */
export function WebinarTrailer() {
  const { openModal } = useUI();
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
