"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

/**
 * The admin's second sign-in step. "setup": the first code from the newly added authenticator; on success the
 * 10 recovery codes are shown once, before continuing. "code": a code from the app, or a recovery code.
 */
export function TwoFactorForm({
  mode,
  redirectTo,
}: {
  mode: "setup" | "code";
  redirectTo: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (codes || left !== null) resultRef.current?.focus();
  }, [codes, left]);

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const code = String(new FormData(ev.currentTarget).get("code") ?? "").trim();
    if (!code) {
      setError("Enter the code.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/account/two-factor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        method?: string;
        recoveryCodes?: string[];
        recoveryCodesLeft?: number;
      };
      if (!res.ok || !data.ok) {
        setError(data.message ?? "That did not work. Please try again.");
        setBusy(false);
        return;
      }
      if (data.recoveryCodes?.length) {
        setCodes(data.recoveryCodes);
        return;
      }
      if (data.method === "recovery") {
        setLeft(data.recoveryCodesLeft ?? 0);
        return;
      }
      window.location.assign(redirectTo);
    } catch {
      setError("We couldn't reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  if (codes) {
    return (
      <div ref={resultRef} tabIndex={-1} className="tfa-codes">
        <h2>Save your recovery codes</h2>
        <p>
          If you lose your phone, each of these codes lets you sign in once instead of an
          authenticator code. Store them somewhere safe, such as a password manager.{" "}
          <strong>They are shown only now.</strong>
        </p>
        <ol className="tfa-code-list">
          {codes.map((c) => (
            <li key={c}>
              <code>{c}</code>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => void navigator.clipboard?.writeText(codes.join("\n"))}
        >
          Copy all codes
        </button>
        <label className="auth-check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I
          have saved these codes
        </label>
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={!saved}
          onClick={() => window.location.assign(redirectTo)}
        >
          Continue
        </button>
      </div>
    );
  }

  if (left !== null) {
    return (
      <div ref={resultRef} tabIndex={-1} className="tfa-codes">
        <p role="status">
          Recovery code accepted. You have <strong>{left}</strong> recovery code
          {left === 1 ? "" : "s"} left.
          {left <= 3 &&
            " Ask for a two-step reset (npm run admin:reset-2fa) and set it up again to get new codes."}
        </p>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => window.location.assign(redirectTo)}
        >
          Continue
        </button>
      </div>
    );
  }

  const useRecovery = mode === "code" && recovery;
  return (
    <form onSubmit={onSubmit} noValidate>
      {error && (
        <p className="auth-error auth-error-form" role="alert">
          {error}
        </p>
      )}
      <div className="auth-field">
        <label htmlFor="tfa-code">{useRecovery ? "Recovery code" : "6-digit code"}</label>
        <input
          key={useRecovery ? "recovery" : "totp"}
          id="tfa-code"
          name="code"
          type="text"
          autoComplete="one-time-code"
          inputMode={useRecovery ? "text" : "numeric"}
          pattern={useRecovery ? undefined : "[0-9 ]*"}
          maxLength={useRecovery ? 20 : 7}
          placeholder={useRecovery ? "XXXXX-XXXXX" : "123456"}
          autoFocus
          required
          aria-invalid={error ? true : undefined}
        />
      </div>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? "Checking…" : mode === "setup" ? "Turn on two-step sign-in" : "Continue"}
      </button>
      {mode === "code" && (
        <p className="auth-switch">
          <button
            type="button"
            className="tfa-link"
            onClick={() => (setRecovery((r) => !r), setError(""))}
          >
            {useRecovery ? "Use a code from the authenticator app" : "Use a recovery code instead"}
          </button>
        </p>
      )}
    </form>
  );
}
