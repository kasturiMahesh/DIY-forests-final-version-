"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PauseIcon, PlayIcon } from "./Icons";

/**
 * Hero background: the static poster image (passed as children, server-rendered, priority) is always
 * there; the English trailer is mounted on top of it after load as a muted, looping, controls-free
 * ambient video. NOT gated and not clickable: it is decoration behind the hero text, so the email gate
 * on the Videos section is unaffected.
 *
 * The poster stays on screen (and the video is never mounted) for visitors who prefer reduced motion
 * or who are on a very constrained connection. A pause/play button (WCAG 2.2.2) drives the cross-origin
 * player through the YouTube postMessage API.
 */
const VIDEO_ID = "8xEZv7Pbes0";
const YT_ORIGIN = "https://www.youtube-nocookie.com";

type NetworkInfo = { saveData?: boolean; effectiveType?: string };

export function HeroBackground({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false); // iframe allowed and created
  const [playing, setPlaying] = useState(false); // the player has reported "playing" at least once
  const [userPaused, setUserPaused] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const userPausedRef = useRef(false);
  const loadedRef = useRef(false); // the iframe has navigated to YouTube; commands before this would be rejected

  const post = useCallback((func: string, args: unknown[] = []) => {
    if (!loadedRef.current) return;
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      YT_ORIGIN,
    );
  }, []);

  // Decide whether to mount, and do it after load / when idle so it never competes with first paint.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection;
    const constrained =
      !!conn &&
      (conn.saveData === true || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g");
    let cancelled = false;

    const start = () => {
      if (!cancelled && !reduce.matches && !constrained) setMounted(true);
    };
    const schedule = () => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 2000 });
      else setTimeout(start, 500);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });

    // If the visitor turns reduced motion on while the page is open, drop the video.
    const onReduceChange = () => {
      if (reduce.matches) {
        setMounted(false);
        setPlaying(false);
      }
    };
    reduce.addEventListener("change", onReduceChange);
    return () => {
      cancelled = true;
      window.removeEventListener("load", schedule);
      reduce.removeEventListener("change", onReduceChange);
    };
  }, []);

  // Listen for the player's state so the video only fades in once it is really playing.
  useEffect(() => {
    if (!mounted) {
      loadedRef.current = false;
      return;
    }
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== YT_ORIGIN || e.source !== iframeRef.current?.contentWindow) return;
      let data: { event?: string; info?: unknown } | null = null;
      try {
        data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      const info = data?.info as { playerState?: number } | number | undefined;
      const state =
        data?.event === "onStateChange" ? info : (info as { playerState?: number })?.playerState;
      if (state === 1) setPlaying(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [mounted]);

  // Do not burn CPU/data while the hero is scrolled out of view.
  useEffect(() => {
    if (!mounted || !rootRef.current) return;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) post("pauseVideo");
      else if (!userPausedRef.current) post("playVideo");
    });
    io.observe(rootRef.current);
    return () => io.disconnect();
  }, [mounted, post]);

  const toggle = () => {
    const next = !userPaused;
    userPausedRef.current = next;
    setUserPaused(next);
    post(next ? "pauseVideo" : "playVideo");
  };

  const visible = playing && !userPaused;
  const src =
    `${YT_ORIGIN}/embed/${VIDEO_ID}?autoplay=1&mute=1&loop=1&playlist=${VIDEO_ID}` +
    `&controls=0&modestbranding=1&playsinline=1&rel=0&disablekb=1&fs=0&iv_load_policy=3` +
    `&enablejsapi=1&origin=${typeof window === "undefined" ? "" : encodeURIComponent(window.location.origin)}`;

  return (
    <>
      <div className="hero-bg" ref={rootRef}>
        {children}
        {mounted && (
          <div className={`hero-video${visible ? " is-visible" : ""}`} aria-hidden="true">
            <iframe
              ref={iframeRef}
              src={src}
              title="Background video: forest restoration"
              tabIndex={-1}
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => {
                loadedRef.current = true;
                // Ask the player to send us its state events, and make sure it is muted.
                iframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
                  YT_ORIGIN,
                );
                post("mute");
              }}
            />
          </div>
        )}
      </div>
      <div className="hero-scrim" aria-hidden="true" />
      {mounted && (
        <button
          type="button"
          className="icon-btn hero-video-toggle"
          aria-label={userPaused ? "Play background video" : "Pause background video"}
          onClick={toggle}
        >
          {userPaused ? <PlayIcon /> : <PauseIcon />}
        </button>
      )}
    </>
  );
}
