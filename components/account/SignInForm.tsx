"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getSession, signIn } from "next-auth/react";
import { ADMIN_PATH, forgotUrl, signUpUrl, twoFactorUrl } from "@/lib/auth-routes";
import { AuthField } from "./AuthField";

/** adminTwoStep: ADMIN_TWO_STEP is on (read on the server by the sign-in page), so admins go to the code page next. */
export function SignInForm({
  redirectTo,
  adminTwoStep,
}: {
  redirectTo: string;
  adminTwoStep: boolean;
}) {
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const email = String(fd.get("email") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    if (!email || !password) {
      setFormError("Enter your email and password.");
      return;
    }
    setFormError("");
    setBusy(true);
    try {
      const result = await signIn("credentials", { email, password, redirect: false });
      if (result?.error || !result?.ok) {
        // One generic message: never reveal whether the email exists.
        setFormError("That email and password don't match. Please try again.");
        setBusy(false);
        return;
      }
      // Admins go to the admin portal, through the second step (an authenticator code) when ADMIN_TWO_STEP is on;
      // customers go straight on.
      const session = await getSession();
      const adminTo = redirectTo === "/" ? ADMIN_PATH : redirectTo;
      window.location.assign(
        session?.user?.role === "ADMIN"
          ? adminTwoStep
            ? twoFactorUrl(adminTo)
            : adminTo
          : redirectTo,
      );
    } catch {
      setFormError("We couldn't reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      {formError && (
        <p className="auth-error auth-error-form" role="alert">
          {formError}
        </p>
      )}
      <AuthField
        id="signin-email"
        name="email"
        type="email"
        label="Email address"
        autoComplete="email"
        inputMode="email"
        maxLength={254}
        required
        aria-invalid={formError ? true : undefined}
      />
      <AuthField
        id="signin-password"
        name="password"
        type={show ? "text" : "password"}
        label="Password"
        autoComplete="current-password"
        maxLength={200}
        required
      />
      <p className="auth-forgot">
        <Link href={forgotUrl(redirectTo)}>Forgot password?</Link>
      </p>
      <label className="auth-check">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        Show password
      </label>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <p className="auth-switch">
        New here?{" "}
        <Link href={signUpUrl(redirectTo === "/" ? undefined : redirectTo)}>Create an account</Link>
      </p>
    </form>
  );
}
