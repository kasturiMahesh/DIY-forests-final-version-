// The single admin gate. EVERY admin page, route handler and server action calls one of these; the layout
// alone is not enough (Next.js does not re-run a layout on client-side navigation between its pages).
//
// The signed-in role comes from the JWT, but a JWT keeps saying ADMIN until it expires, so each call also
// re-reads the user's role from the database: a demoted or deleted admin is locked out on the next request.
import { forbidden, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { auth } from "./auth";
import { signInUrl } from "./auth-routes";
import { prisma } from "./prisma";

export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
}

export type AdminLookup =
  { state: "anonymous" } | { state: "not-admin" } | { state: "admin"; admin: AdminUser };

/** Who is asking: nobody, a signed-in non-admin, or a verified admin. Never throws, never redirects. */
export async function lookupAdmin(): Promise<AdminLookup> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return { state: "anonymous" };
  // Cheap indexed read; the source of truth for the role (not the possibly stale token).
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user || user.role !== "ADMIN") return { state: "not-admin" };
  return { state: "admin", admin: { id: user.id, email: user.email, name: user.name } };
}

/**
 * For admin PAGES. Signed out: redirect to sign-in with a way back. Signed in but not an admin: a real HTTP
 * 403 "Not authorized" page (app/forbidden.tsx), not a dead end and not a redirect loop.
 */
export async function requireAdminPage(returnTo: string): Promise<AdminUser> {
  const r = await lookupAdmin();
  if (r.state === "anonymous") redirect(signInUrl(returnTo));
  if (r.state === "not-admin") forbidden();
  return r.admin;
}

/** For admin ROUTE HANDLERS: returns the admin, or a ready-made 401/403 JSON response to send back. */
export async function requireAdminApi(): Promise<AdminUser | NextResponse> {
  const r = await lookupAdmin();
  if (r.state === "admin") return r.admin;
  return NextResponse.json(
    { ok: false, error: r.state === "anonymous" ? "Sign in required." : "Not authorized." },
    { status: r.state === "anonymous" ? 401 : 403 },
  );
}

/** For SERVER ACTIONS: throws unless the caller is a verified admin. */
export async function requireAdminAction(): Promise<AdminUser> {
  const r = await lookupAdmin();
  if (r.state !== "admin") throw new Error("Not authorized.");
  return r.admin;
}
