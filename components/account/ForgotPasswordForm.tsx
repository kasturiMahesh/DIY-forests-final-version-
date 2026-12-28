"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { signInUrl } from "@/lib/auth-routes";
import { AuthField } from "./AuthField";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ForgotPasswordForm({ redirectTo }: { redirectTo: string }) {
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const email = String(new FormData(ev.currentTarget).get("email") ?? "").trim();
    setFormError("");
    if (!EMAIL_RE.test(email)) {
      setError("Please enter a valid email address.");
      ev.currentTarget.querySelector<HTMLInputElement>('[name="email"]')?.focus();
      return;
    }
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/account/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, redirect: redirectTo }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        errors?: { email?: string };
      };
      setBusy(false);
      if (!res.ok) {
        if (data.errors?.email) setError(data.errors.email);
        else setFormError(data.message ?? "Something went wrong. Please try again.");
        return;
      }
      setDone(data.message ?? "Check your email for a link to reset your password.");
      setTimeout(() => doneRef.current?.focus(), 0);
    } catch {
      setBusy(false);
      setFormError("We couldn't reach the server. Check your connection and try again.");
    }
  };

  if (done) {
    return (
      <div role="status" tabIndex={-1} ref={doneRef}>
        <p className="auth-lede">{done}</p>
        <p className="auth-lede">
          Didn&apos;t get it? Check your spam folder, or wait a minute and try again.
        </p>
        <Link
          className="btn btn-primary btn-block"
          href={signInUrl(redirectTo === "/" ? undefined : redirectTo)}
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      {formError && (
        <p className="auth-error auth-error-form" role="alert">
          {formError}
        </p>
      )}
      <AuthField
        id="forgot-email"
        name="email"
        type="email"
        label="Email address"
        autoComplete="email"
        inputMode="email"
        maxLength={254}
        required
        error={error}
      />
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? "Sending…" : "Send reset link"}
      </button>
      <p className="auth-switch">
        Remembered it?{" "}
        <Link href={signInUrl(redirectTo === "/" ? undefined : redirectTo)}>Sign in</Link>
      </p>
    </form>
  );
}
