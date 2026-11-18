"use client";

// =====================================================================================
// MOCK ONLY: stores email in localStorage for now. Replace with a real API call +
// database write once the backend phase starts. Admin visibility into captured emails
// requires that backend work — see project notes.
// =====================================================================================
//
// This form does NOT send the email anywhere and nothing is persisted server-side.
// On a valid email it calls saveVideoLead() (lib/video-lead.ts), which writes
//   localStorage["diy-forests-video-lead"]      = {"email","unlockedAt"}
//   localStorage["diy-forests-videos-unlocked"] = "true"
// and then unlocks every video in this browser.
// TODO: replace with API call in backend pass (create lead record, send nothing from the client)

import { useId, useState, type FormEvent } from "react";
import { isValidEmail, saveVideoLead } from "@/lib/video-lead";

export function VideoGate({ videoTitle, onUnlock }: { videoTitle: string; onUnlock: () => void }) {
  const uid = useId();
  const inputId = `${uid}-email`;
  const errorId = `${uid}-error`;
  const hintId = `${uid}-hint`;
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setError("Please enter a valid email address, for example name@example.com.");
      return;
    }
    setError("");
    saveVideoLead(email); // MOCK ONLY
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
        <button type="submit" className="btn btn-primary btn-block">
          Unlock and watch
        </button>
        <p id={hintId} className="video-gate-hint">
          We&apos;ll only use this to send you occasional updates. No spam.
        </p>
      </form>
    </div>
  );
}
