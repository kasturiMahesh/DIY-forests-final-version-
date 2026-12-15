// Video email gate, client side.
//
// The lead itself is stored in the database (POST /api/videos/unlock creates a VideoLead row). localStorage is
// only a convenience flag so the same browser is not asked again:
//   localStorage["diy-forests-video-lead"]       = {"email": "...", "unlockedAt": "<ISO date>"}
//   localStorage["diy-forests-videos-unlocked"]  = "true"
// Clearing it (or private browsing / blocked storage) just shows the gate again; the visitor re-enters their
// email and a new lead row is appended. There is no account and no session to restore, and the email is
// format-checked only (no verification).

import type { StoredVideoLead } from "./types";

export const VIDEO_LEAD_KEY = "diy-forests-video-lead";
export const VIDEO_UNLOCKED_KEY = "diy-forests-videos-unlocked";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isValidEmail = (value: string) => EMAIL_RE.test(value.trim());

/** Unlocked only when the flag is set AND a lead record with a valid email exists (a stray flag is not enough). */
export function isVideosUnlocked(): boolean {
  try {
    if (window.localStorage.getItem(VIDEO_UNLOCKED_KEY) !== "true") return false;
    const lead = JSON.parse(
      window.localStorage.getItem(VIDEO_LEAD_KEY) ?? "null",
    ) as Partial<StoredVideoLead> | null;
    return !!lead && typeof lead.email === "string" && isValidEmail(lead.email);
  } catch {
    return false;
  }
}

/** Sets the browser-side "already unlocked" convenience flag. */
export function saveVideoLead(email: string): StoredVideoLead {
  const lead: StoredVideoLead = { email: email.trim(), unlockedAt: new Date().toISOString() };
  try {
    window.localStorage.setItem(VIDEO_LEAD_KEY, JSON.stringify(lead));
    window.localStorage.setItem(VIDEO_UNLOCKED_KEY, "true");
  } catch {
    // Storage unavailable: the visitor can still watch in this session (state lives in the modal).
  }
  return lead;
}

/**
 * Records the lead in the database. Waits at most `maxWaitMs` so the visitor never stares at a slow
 * network, and never throws: a failed request must not stop anyone watching (the request carries on in the
 * background via keepalive).
 */
export async function submitVideoLead(
  email: string,
  videoId: string,
  maxWaitMs = 1500,
): Promise<void> {
  try {
    const request = fetch("/api/videos/unlock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: email.trim(), videoId }),
      keepalive: true,
    }).catch(() => undefined);
    await Promise.race([request, new Promise((r) => setTimeout(r, maxWaitMs))]);
  } catch {
    // ignore
  }
}
