"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { forgotUrl, MIN_PASSWORD_LENGTH, RESET_TOKEN_MINUTES, signInUrl } from "@/lib/auth-routes";
import { AuthField } from "./AuthField";

type Errors = Partial<Record<"password" | "confirm", string>>;

/** New password + confirm, with the same rules, fields and show/hide toggle as sign-up. */
export function ResetPasswordForm({ token, redirectTo }: { token: string; redirectTo: string }) {
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [state, setState] = useState<"form" | "done" | "expired">("form");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const signIn = signInUrl(redirectTo === "/" ? undefined : redirectTo);

  // Take the token out of the address bar (history, screen sharing); it stays in memory for the submit.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("token")) {
      url.searchParams.delete("token");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);
  useEffect(() => {
    if (state !== "form") resultRef.current?.focus();
  }, [state]);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirm") ?? "");
    const next: Errors = {};
    if (password.length < MIN_PASSWORD_LENGTH)
      next.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (confirm !== password) next.confirm = "The two passwords do not match.";
    setErrors(next);
    setFormError("");
    if (Object.keys(next).length) {
      const first = next.password ? "password" : "confirm";
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/account/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
      setBusy(false);
      if (res.ok) return setState("done");
      if (data.code === "invalid_token") return setState("expired");
      if (data.code === "weak_password") return setErrors({ password: data.message });
      setFormError(data.message ?? "Something went wrong. Please try again.");
    } catch {
      setBusy(false);
      setFormError("We couldn't reach the server. Check your connection and try again.");
    }
  };

  if (state === "done") {
    return (
      <div role="status" tabIndex={-1} ref={resultRef}>
        <h2 className="auth-subhead">Your password has been changed</h2>
        <p className="auth-lede">
          You can sign in with your new password now. Any other devices have been signed out.
        </p>
        <Link className="btn btn-primary btn-block" href={signIn}>
          Sign in
        </Link>
      </div>
    );
  }
  if (state === "expired") return <ExpiredLink redirectTo={redirectTo} focusRef={resultRef} />;

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate>
      {formError && (
        <p className="auth-error auth-error-form" role="alert">
          {formError}
        </p>
      )}
      <AuthField
        id="reset-password"
        name="password"
        type={show ? "text" : "password"}
        label="New password"
        autoComplete="new-password"
        maxLength={200}
        required
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        error={errors.password}
      />
      <AuthField
        id="reset-confirm"
        name="confirm"
        type={show ? "text" : "password"}
        label="Confirm new password"
        autoComplete="new-password"
        maxLength={200}
        required
        error={errors.confirm}
      />
      <label className="auth-check">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        Show passwords
      </label>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? "Saving…" : "Set new password"}
      </button>
    </form>
  );
}

/** Shown for an invalid, used or expired link (on load, or when the submit finds it expired). */
export function ExpiredLink({
  redirectTo,
  focusRef,
}: {
  redirectTo: string;
  focusRef?: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div role="status" tabIndex={-1} ref={focusRef}>
      <h2 className="auth-subhead">This link doesn&apos;t work any more</h2>
      <p className="auth-lede">
        Reset links work once and only for {RESET_TOKEN_MINUTES} minutes. No problem: ask for a new
        one and we&apos;ll email it to you.
      </p>
      <Link className="btn btn-primary btn-block" href={forgotUrl(redirectTo)}>
        Get a new link
      </Link>
    </div>
  );
}
