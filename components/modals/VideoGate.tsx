"use client";

// Email gate. On a valid email it sets the browser-side "already unlocked" flag (saveVideoLead) and records
// the lead in the database via POST /api/videos/unlock (submitVideoLead), then unlocks every video in this
// browser. The email is format-checked only; there is no verification, account or sign-in.

import { useId, useState, type FormEvent } from "react";
import { isValidEmail, saveVideoLead, submitVideoLead } from "@/lib/video-lead";

export function VideoGate({
  videoId,
  videoTitle,
  onUnlock,
}: {
  videoId: string;
  videoTitle: string;
  onUnlock: () => void;
}) {
  const uid = useId();
  const inputId = `${uid}-email`;
  const errorId = `${uid}-error`;
  const hintId = `${uid}-hint`;
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    if (!isValidEmail(email)) {
      setError("Please enter a valid email address, for example name@example.com.");
      return;
    }
    setError("");
    setBusy(true);
    saveVideoLead(email);
    await submitVideoLead(email, videoId); // brief wait at most; a failure never blocks watching
    onUnlock();
  };

  return (
    <div className="video-gate">
      <h3>Enter your email to watch</h3>
      <p className="video-gate-for">{videoTitle}</p>
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor={inputId} className="video-gate-label">
          Email address
        </label>
        <input
          id={inputId}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${error ? errorId + " " : ""}${hintId}`}
          data-autofocus
        />
        <p id={errorId} className="video-gate-error" role="alert">
          {error}
        </p>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          Unlock and watch
        </button>
        <p id={hintId} className="video-gate-hint">
          We&apos;ll only use this to send you occasional updates. No spam.
        </p>
      </form>
    </div>
  );
}
