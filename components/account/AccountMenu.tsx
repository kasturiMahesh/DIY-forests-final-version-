"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import {
  ADMIN_PATH,
  BOOKINGS_PATH,
  CHANGE_PASSWORD_PATH,
  SIGN_IN_PATH,
  signInUrl,
} from "@/lib/auth-routes";

function useSignInHref() {
  const pathname = usePathname();
  // Come back to the page they were on, except from the account pages themselves.
  return pathname && !pathname.startsWith("/account") && pathname !== "/"
    ? signInUrl(pathname)
    : SIGN_IN_PATH;
}

function displayName(user: { name?: string | null; email?: string | null }) {
  return user.name?.trim() || user.email?.split("@")[0] || "Account";
}

/** Desktop header: "Sign in" when signed out; the user's name with a small menu when signed in. */
export function AccountMenu() {
  const { data, status } = useSession();
  const signInHref = useSignInHref();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (status === "loading") return <span className="acct acct-placeholder" aria-hidden="true" />;

  if (!data?.user) {
    return (
      <Link className="acct acct-btn" href={signInHref}>
        Sign in
      </Link>
    );
  }

  const name = displayName(data.user);
  return (
    <div
      className="acct acct-wrap"
      ref={rootRef}
      onBlur={(e) => {
        // Close when keyboard focus leaves the whole menu.
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="acct-btn"
        aria-expanded={open}
        aria-controls="account-menu"
        aria-label={`Account menu for ${name}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="acct-avatar" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
        <span className="acct-name">{name}</span>
        <svg className="acct-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path
            d="M2 4.5l4 4 4-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </button>
      {open && (
        <div className="acct-panel" id="account-menu">
          <p className="acct-email">{data.user.email}</p>
          {/* Display only: /admin verifies the role itself on the server. */}
          {data.user.role === "ADMIN" ? (
            <Link href={ADMIN_PATH} onClick={() => setOpen(false)}>
              Admin portal
            </Link>
          ) : (
            <Link href={BOOKINGS_PATH} onClick={() => setOpen(false)}>
              My bookings
            </Link>
          )}
          <Link href={CHANGE_PASSWORD_PATH} onClick={() => setOpen(false)}>
            Change password
          </Link>
          <button type="button" onClick={() => signOut({ callbackUrl: "/" })}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Mobile menu (<=860px): the same links inline at the bottom of the hamburger menu. */
export function MobileAccountLinks({ onNavigate }: { onNavigate: () => void }) {
  const { data, status } = useSession();
  const signInHref = useSignInHref();
  if (status === "loading") return null;
  if (!data?.user) {
    return (
      <Link href={signInHref} onClick={onNavigate}>
        Sign in
      </Link>
    );
  }
  return (
    <>
      <p className="acct-mobile-who">Signed in as {displayName(data.user)}</p>
      {data.user.role === "ADMIN" ? (
        <Link href={ADMIN_PATH} onClick={onNavigate}>
          Admin portal
        </Link>
      ) : (
        <Link href={BOOKINGS_PATH} onClick={onNavigate}>
          My bookings
        </Link>
      )}
      <Link href={CHANGE_PASSWORD_PATH} onClick={onNavigate}>
        Change password
      </Link>
      <button
        type="button"
        className="acct-mobile-out"
        onClick={() => signOut({ callbackUrl: "/" })}
      >
        Sign out
      </button>
    </>
  );
}
