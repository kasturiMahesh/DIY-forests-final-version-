"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { MIN_PASSWORD_LENGTH, signInUrl } from "@/lib/auth-routes";
import { AuthField } from "./AuthField";

type Errors = Partial<Record<"name" | "email" | "password" | "confirm", string>>;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function SignUpForm({ redirectTo }: { redirectTo: string }) {
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const focusFirstInvalid = (e: Errors) => {
    const order = ["name", "email", "password", "confirm"] as const;
    const first = order.find((k) => e[k]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const name = String(fd.get("name") ?? "").trim();
    const email = String(fd.get("email") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirm") ?? "");

    const next: Errors = {};
    if (!name) next.name = "Please enter your name.";
    if (!EMAIL_RE.test(email)) next.email = "Please enter a valid email address.";
    if (password.length < MIN_PASSWORD_LENGTH)
      next.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (confirm !== password) next.confirm = "The two passwords do not match.";
    setFormError("");
    setErrors(next);
    if (Object.keys(next).length) return focusFirstInvalid(next);

    setBusy(true);
    try {
      const res = await fetch("/api/account/sign-up", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { errors?: Errors; message?: string };
      if (!res.ok) {
        const server = data.errors ?? {};
        setErrors(server);
        if (!Object.keys(server).length)
          setFormError(data.message ?? "Something went wrong. Please try again.");
        setBusy(false);
        return focusFirstInvalid(server);
      }
      // Account created: sign in straight away, then continue to where they were headed.
      const result = await signIn("credentials", { email, password, redirect: false });
      if (result?.error) {
        window.location.assign(signInUrl(redirectTo));
        return;
      }
      window.location.assign(redirectTo);
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate>
      {formError && (
        <p className="auth-error auth-error-form" role="alert">
          {formError}
        </p>
      )}
      <AuthField
        id="signup-name"
        name="name"
        label="Full name"
        autoComplete="name"
        maxLength={100}
        required
        error={errors.name}
      />
      <AuthField
        id="signup-email"
        name="email"
        type="email"
        label="Email address"
        autoComplete="email"
        inputMode="email"
        maxLength={254}
        required
        error={errors.email}
      />
      <AuthField
        id="signup-password"
        name="password"
        type={show ? "text" : "password"}
        label="Password"
        autoComplete="new-password"
        maxLength={200}
        required
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        error={errors.password}
      />
      <AuthField
        id="signup-confirm"
        name="confirm"
        type={show ? "text" : "password"}
        label="Confirm password"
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
        {busy ? "Creating account…" : "Create account"}
      </button>
      <p className="auth-switch">
        Already have an account?{" "}
        <Link href={signInUrl(redirectTo === "/" ? undefined : redirectTo)}>Sign in</Link>
      </p>
    </form>
  );
}
