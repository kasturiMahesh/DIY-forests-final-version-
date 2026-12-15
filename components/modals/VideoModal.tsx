"use client";

import { useEffect, useRef, useState } from "react";
import { isVideosUnlocked } from "@/lib/video-lead";
import { useVideoTracking } from "@/lib/use-video-tracking";
import type { Video } from "@/lib/types";
import { useUI } from "@/lib/ui-context";
import { CloseIcon } from "../Icons";
import { VideoGate } from "./VideoGate";

/**
 * Shared player modal. Shows the email gate until videos are unlocked in this browser
 * (see VideoGate), then mounts the YouTube iframe. The iframe is created only
 * here, after the visitor opens a video and passes the gate, so nothing loads from YouTube
 * until then.
 */
export function VideoModal({ video }: { video: Video }) {
  const { closeModal } = useUI();
  const rootRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [unlocked, setUnlocked] = useState(() => isVideosUnlocked());

  // Anonymous watch pings (start / every 30 s / pause-close) while the unlocked video plays.
  useVideoTracking(video.id, iframeRef, unlocked);

  // Move focus to the right control whenever the view changes (gate input, or close button on playback).
  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [unlocked]);

  return (
    <div ref={rootRef}>
      <button
        className="icon-btn close-x"
        type="button"
        onClick={closeModal}
        aria-label="Close video"
        data-autofocus={unlocked ? "" : undefined}
      >
        <CloseIcon />
      </button>
      {unlocked ? (
        <>
          <div className="video-frame">
            <iframe
              ref={iframeRef}
              src={`https://www.youtube-nocookie.com/embed/${video.youtubeId}?autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
              title={video.title}
              loading="lazy"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen" // "fullscreen" here replaces allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          <p className="video-modal-title">{video.title}</p>
          {/* Focus guard: Tab leaving the iframe (focus inside it is invisible to our key handler)
              lands here and is sent back to the Close button, so keyboard focus stays in the modal. */}
          <span
            className="video-focus-guard"
            data-focus-guard=""
            tabIndex={0}
            aria-hidden="true"
            onFocus={() => rootRef.current?.querySelector<HTMLElement>(".close-x")?.focus()}
          />
        </>
      ) : (
        <VideoGate videoId={video.id} videoTitle={video.title} onUnlock={() => setUnlocked(true)} />
      )}
    </div>
  );
}
