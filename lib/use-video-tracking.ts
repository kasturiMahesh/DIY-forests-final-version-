"use client";

// Watch tracking for the video modal. Listens to the YouTube player through the iframe postMessage protocol
// (the same approach as components/HeroBackground.tsx: no third-party script) and sends pings to
// POST /api/videos/view: one on start, one about every 30 s while playing, and one on pause/end/close.
// Each ping carries the seconds actually played since the previous ping. Aggregate-grade accuracy only.
import { useEffect, type RefObject } from "react";

export const YT_ORIGIN = "https://www.youtube-nocookie.com";
const ANON_KEY = "diy-forests-anon-id";
const PROGRESS_MS = 30_000;

/** Random per-browser id (not an email, not tied to any account). Falls back to a per-page id if storage is blocked. */
let memoryId: string | null = null;
export function getAnonSessionId(): string {
  const make = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  try {
    let id = window.localStorage.getItem(ANON_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = make();
      window.localStorage.setItem(ANON_KEY, id);
    }
    return id;
  } catch {
    return (memoryId ??= make());
  }
}

type PingType = "start" | "progress" | "end";

function send(videoId: string, type: PingType, watchedSeconds: number) {
  try {
    void fetch("/api/videos/view", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoId, type, watchedSeconds, anonSessionId: getAnonSessionId() }),
      keepalive: true, // lets the final ping survive the modal closing or the tab unloading
    }).catch(() => undefined);
  } catch {
    // tracking must never affect playback
  }
}

export function useVideoTracking(
  videoId: string,
  iframeRef: RefObject<HTMLIFrameElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!enabled || !iframe) return;

    let started = false;
    let playingSince: number | null = null; // wall-clock start of the current playing stretch
    let carryMs = 0; // sub-second remainder not yet reported
    let lastState: number | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let gotMessage = false;

    const flush = (type: PingType) => {
      const now = Date.now();
      const total = carryMs + (playingSince === null ? 0 : now - playingSince);
      const secs = Math.floor(total / 1000);
      carryMs = total - secs * 1000;
      if (playingSince !== null) playingSince = now;
      if (secs > 0 || type === "start") send(videoId, type, secs);
    };
    const stopTimer = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onPlaying = () => {
      if (playingSince === null) playingSince = Date.now();
      if (!started) {
        started = true;
        send(videoId, "start", 0);
      }
      if (!timer) timer = setInterval(() => flush("progress"), PROGRESS_MS);
    };
    const onStopped = () => {
      if (playingSince === null) return;
      flush("end");
      playingSince = null;
      stopTimer();
    };
    const onState = (state: number) => {
      if (state === lastState) return;
      lastState = state;
      if (state === 1)
        onPlaying(); // playing
      else if (state === 2 || state === 0) onStopped(); // paused / ended
      // -1 unstarted, 3 buffering, 5 cued: ignored (buffering keeps the clock running, which is fine here)
    };

    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.contentWindow || e.origin !== YT_ORIGIN) return;
      gotMessage = true;
      let d: { event?: string; info?: unknown };
      try {
        d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (d?.event === "onStateChange" && typeof d.info === "number") onState(d.info);
      else if (d?.event === "infoDelivery" || d?.event === "initialDelivery") {
        const s = (d.info as { playerState?: unknown } | undefined)?.playerState;
        if (typeof s === "number") onState(s);
      }
    };

    // Ask the player to start reporting. Retry briefly until it answers (it may not be loaded yet).
    const handshake = () => {
      iframe.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
        YT_ORIGIN,
      );
      iframe.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }),
        YT_ORIGIN,
      );
    };
    let tries = 0;
    const retry = setInterval(() => {
      if (gotMessage || ++tries > 40) return clearInterval(retry);
      handshake();
    }, 500);
    iframe.addEventListener("load", handshake);
    window.addEventListener("message", onMessage);
    const onPageHide = () => onStopped();
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearInterval(retry);
      stopTimer();
      iframe.removeEventListener("load", handshake);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("pagehide", onPageHide);
      onStopped(); // modal closed (or video swapped) while playing: send the final ping
    };
  }, [videoId, iframeRef, enabled]);
}
