// =====================================================================================
// MOCK ONLY: stores email in localStorage for now. Replace with a real API call +
// database write once the backend phase starts. Admin visibility into captured emails
// requires that backend work — see project notes.
// =====================================================================================
//
// Nothing here is sent anywhere. The "lead" lives only in this browser:
//   localStorage["diy-forests-video-lead"]       = {"email": "...", "unlockedAt": "<ISO date>"}
//   localStorage["diy-forests-videos-unlocked"]  = "true"
// Either key being cleared (or private browsing / blocked storage) just shows the gate again.

import type { VideoLead } from "./types";

export const VIDEO_LEAD_KEY = "diy-forests-video-lead";
export const VIDEO_UNLOCKED_KEY = "diy-forests-videos-unlocked";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isValidEmail = (value: string) => EMAIL_RE.test(value.trim());

export function isVideosUnlocked(): boolean {
  try {
    return window.localStorage.getItem(VIDEO_UNLOCKED_KEY) === "true";
  } catch {
    return false;
  }
}

/** MOCK ONLY — see the banner at the top of this file. */
export function saveVideoLead(email: string): VideoLead {
  const lead: VideoLead = { email: email.trim(), unlockedAt: new Date().toISOString() };
  try {
    window.localStorage.setItem(VIDEO_LEAD_KEY, JSON.stringify(lead));
    window.localStorage.setItem(VIDEO_UNLOCKED_KEY, "true");
  } catch {
    // Storage unavailable: the visitor can still watch in this session (state lives in the modal).
  }
  return lead;
}
