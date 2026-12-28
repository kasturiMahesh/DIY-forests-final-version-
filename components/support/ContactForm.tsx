"use client";

import { useRef, useState, type FormEvent } from "react";
import { AuthField } from "@/components/account/AuthField";
import {
  HONEYPOT_FIELD,
  MESSAGE_MAX,
  MESSAGE_MIN,
  SUPPORT_TOPICS,
  validateSupport,
  type SupportErrors,
  type SupportField,
} from "@/lib/support";

const ORDER: SupportField[] = ["name", "email", "phone", "topic", "message"];

/** Public contact form. Same validation as the server; the server re-checks everything. */
export function ContactForm({ name = "", email = "" }: { name?: string; email?: string }) {
  const [errors, setErrors] = useState<SupportErrors>({});
  const [formError, setFormError] = useState("");
  const [sent, setSent] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const sentRef = useRef<HTMLDivElement>(null);

  const focusFirst = (e: SupportErrors) => {
    const first = ORDER.find((k) => e[k]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  };

  const onSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    const body = Object.fromEntries(fd.entries()) as Record<string, string>;
    const v = validateSupport(body);
    setFormError("");
    if (!v.ok) {
      setErrors(v.errors);
      return focusFirst(v.errors);
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        errors?: SupportErrors;
      };
      setBusy(false);
      if (!res.ok) {
        const server = data.errors ?? {};
        setErrors(server);
        if (!Object.keys(server).length)
          setFormError(data.message ?? "Something went wrong. Please try again.");
        return focusFirst(server);
      }
      setSent(data.message ?? "Thanks! We've received your message.");
      setTimeout(() => sentRef.current?.focus(), 0);
    } catch {
      setBusy(false);
      setFormError("We couldn't reach the server. Check your connection and try again.");
    }
  };

  if (sent) {
    return (
      <div className="cp-card" role="status" tabIndex={-1} ref={sentRef}>
        <p>
          <strong>{sent}</strong>
        </p>
        <p>We&apos;ve also sent a copy to your email address.</p>
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="cp-card contact-form">
      {formError && (
        <p className="auth-error auth-error-form" role="alert">
          {formError}
        </p>
      )}
      <AuthField
        id="contact-name"
        name="name"
        label="Your name"
        autoComplete="name"
        maxLength={100}
        defaultValue={name}
        required
        error={errors.name}
      />
      <AuthField
        id="contact-email"
        name="email"
        type="email"
        label="Email address"
        autoComplete="email"
        inputMode="email"
        maxLength={254}
        defaultValue={email}
        required
        hint="We'll reply to this address."
        error={errors.email}
      />
      <AuthField
        id="contact-phone"
        name="phone"
        type="tel"
        label="Phone (optional)"
        autoComplete="tel"
        inputMode="tel"
        maxLength={20}
        error={errors.phone}
      />
      <div className="auth-field">
        <label htmlFor="contact-topic" className="auth-label">
          Topic
        </label>
        <select
          id="contact-topic"
          name="topic"
          className="contact-select"
          defaultValue=""
          required
          aria-invalid={errors.topic ? true : undefined}
          aria-describedby={errors.topic ? "contact-topic-error" : undefined}
        >
          <option value="" disabled>
            Choose a topic
          </option>
          {SUPPORT_TOPICS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        {errors.topic && (
          <p id="contact-topic-error" className="auth-error">
            {errors.topic}
          </p>
        )}
      </div>
      <div className="auth-field">
        <label htmlFor="contact-message" className="auth-label">
          Message
        </label>
        <textarea
          id="contact-message"
          name="message"
          className="bk-reason"
          rows={6}
          minLength={MESSAGE_MIN}
          maxLength={MESSAGE_MAX}
          required
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={`contact-message-hint${errors.message ? " contact-message-error" : ""}`}
        />
        <p id="contact-message-hint" className="auth-hint">
          {MESSAGE_MIN} to {MESSAGE_MAX} characters. If it&apos;s about a booking, the webinar date
          helps.
        </p>
        {errors.message && (
          <p id="contact-message-error" className="auth-error">
            {errors.message}
          </p>
        )}
      </div>
      {/* Honeypot: hidden from people and screen readers; bots that fill every field give themselves away. */}
      <div className="hp-field" aria-hidden="true">
        <label htmlFor="contact-website">Website</label>
        <input id="contact-website" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" />
      </div>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
