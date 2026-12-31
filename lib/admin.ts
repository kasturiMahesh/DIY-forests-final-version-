// The single admin gate. EVERY admin page, route handler and server action calls one of these; the layout
// alone is not enough (Next.js does not re-run a layout on client-side navigation between its pages).
//
// The signed-in role comes from the JWT, but a JWT keeps saying ADMIN until it expires, so each call also
// re-reads the user's role from the database: a demoted or deleted admin is locked out on the next request.
//
// An admin also needs this sign-in's second step (authenticator or recovery code, lib/admin-two-factor.ts) before
// any admin page, route or action works. Until then pages redirect to the two-step page; routes and actions refuse.
// That second step applies only while ADMIN_TWO_STEP=on (lib/admin-two-step.ts); when it is off, the database role
// check below is the whole gate.
import { forbidden, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { secondStepState } from "./admin-two-factor";
import { adminTwoStepEnabled } from "./admin-two-step";
import { auth } from "./auth";
import { signInUrl, twoFactorUrl } from "./auth-routes";
import { prisma } from "./prisma";

export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
}

export type AdminLookup =
  | { state: "anonymous" }
  | { state: "not-admin" }
  /** An admin whose second step is not done yet: "setup" (first time), "code", or "invalid" (sign in again). */
  | { state: "second-step"; step: "setup" | "code" | "invalid"; admin: AdminUser }
  | { state: "admin"; admin: AdminUser };

/** Who is asking: nobody, a signed-in non-admin, an admin before the second step, or a verified admin. Never throws. */
export async function lookupAdmin(): Promise<AdminLookup> {
  if (testSession !== undefined) return adminLookupFor(testSession);
  return adminLookupFor(await auth());
}

// Tests only (like setEmailTransportForTests): the session the admin gate sees, so server actions can be called
// directly. Refused in production.
let testSession: Session | null | undefined;
export function setAdminSessionForTests(session: Session | null | undefined) {
  if (process.env.NODE_ENV === "production") throw new Error("Not available in production.");
  testSession = session;
}

/** lookupAdmin() for a given session (exported for tests). */
export async function adminLookupFor(session: Session | null): Promise<AdminLookup> {
  const id = session?.user?.id;
  if (!id) return { state: "anonymous" };
  // Cheap indexed read; the source of truth for the role (not the possibly stale token).
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user || user.role !== "ADMIN") return { state: "not-admin" };
  const admin = { id: user.id, email: user.email, name: user.name };
  if (!adminTwoStepEnabled()) return { state: "admin", admin }; // ADMIN_TWO_STEP off: the password is enough
  const second = await secondStepState(user.id, session?.adminSignInId);
  if (second.state !== "verified") return { state: "second-step", step: second.state, admin };
  return { state: "admin", admin };
}

/**
 * For admin PAGES. Signed out: redirect to sign-in with a way back. Signed in but not an admin: a real HTTP
 * 403 "Not authorized" page (app/forbidden.tsx), not a dead end and not a redirect loop. An admin before the
 * second step: the two-step page, which comes back here afterwards.
 */
export async function requireAdminPage(returnTo: string): Promise<AdminUser> {
  const r = await lookupAdmin();
  if (r.state === "anonymous") redirect(signInUrl(returnTo));
  if (r.state === "not-admin") forbidden();
  if (r.state === "second-step") redirect(twoFactorUrl(returnTo));
  return r.admin;
}

/** For admin ROUTE HANDLERS: returns the admin, or a ready-made 401/403 JSON response to send back. */
export async function requireAdminApi(): Promise<AdminUser | NextResponse> {
  const r = await lookupAdmin();
  if (r.state === "admin") return r.admin;
  const error =
    r.state === "anonymous"
      ? "Sign in required."
      : r.state === "second-step"
        ? "Two-step sign-in required."
        : "Not authorized.";
  return NextResponse.json({ ok: false, error }, { status: r.state === "anonymous" ? 401 : 403 });
}

/** For SERVER ACTIONS: throws unless the caller is a verified admin. */
export async function requireAdminAction(): Promise<AdminUser> {
  const r = await lookupAdmin();
  if (r.state !== "admin") throw new Error("Not authorized.");
  return r.admin;
}
