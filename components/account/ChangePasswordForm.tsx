"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { forgotUrl, MIN_PASSWORD_LENGTH, SIGN_IN_PATH } from "@/lib/auth-routes";
import { AuthField } from "./AuthField";

type Field = "current" | "password" | "confirm";
type Errors = Partial<Record<Field, string>>;

/**
 * Current password + new + confirm, with the reset form's rules and show/hide toggle. The change signs out every
 * session, this one included, so on success it signs this device straight back in with the new password.
 */
export function ChangePasswordForm({
  email,
  back,
}: {
  email: string;
  back: { href: string; label: string };
}) {
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [state, setState] = useState<"form" | "done" | "signed-out">("form");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state !== "form") resultRef.current?.focus();
  }, [state]);

  const focusFirst = (e: Errors) => {
    const first = (["current", "password", "confirm"] as const).find((f) => e[f]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const current = String(fd.get("current") ?? "");
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirm") ?? "");
    const next: Errors = {};
    if (!current) next.current = "Please enter your current password.";
    if (password.length < MIN_PASSWORD_LENGTH)
      next.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    else if (password === current)
      next.password = "Your new password must be different from the current one.";
    if (confirm !== password) next.confirm = "The two passwords do not match.";
    setErrors(next);
    setFormError("");
    if (Object.keys(next).length) return focusFirst(next);

    setBusy(true);
    try {
      const res = await fetch("/api/account/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ current, password, confirm }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        errors?: Errors;
      };
      if (!res.ok) {
        setBusy(false);
        if (res.status === 401) return setState("signed-out");
        if (data.errors) {
          setErrors(data.errors);
          return focusFirst(data.errors);
        }
        return setFormError(data.message ?? "Something went wrong. Please try again.");
      }
      // The change signed out this session too: sign back in with the new password.
      const again = await signIn("credentials", { email, password, redirect: false }).catch(
        () => null,
      );
      setBusy(false);
      setState(again?.ok && !again.error ? "done" : "signed-out");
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
          You&apos;re still signed in here. Any other devices have been signed out.
        </p>
        <Link className="btn btn-primary btn-block" href={back.href}>
          {back.label}
        </Link>
      </div>
    );
  }
  if (state === "signed-out") {
    return (
      <div role="status" tabIndex={-1} ref={resultRef}>
        <h2 className="auth-subhead">Please sign in again</h2>
        <p className="auth-lede">
          Your session has ended. If you just changed your password, sign in with the new one.
        </p>
        <a className="btn btn-primary btn-block" href={SIGN_IN_PATH}>
          Sign in
        </a>
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate>
      {formError && (
        <p className="auth-error auth-error-form" role="alert">
          {formError}
        </p>
      )}
      <AuthField
        id="change-current"
        name="current"
        type={show ? "text" : "password"}
        label="Current password"
        autoComplete="current-password"
        maxLength={200}
        required
        error={errors.current}
      />
      <AuthField
        id="change-password"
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
        id="change-confirm"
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
        {busy ? "Saving…" : "Change password"}
      </button>
      <p className="auth-switch">
        Forgot your current password? <Link href={forgotUrl()}>Reset it by email</Link>
      </p>
    </form>
  );
}
