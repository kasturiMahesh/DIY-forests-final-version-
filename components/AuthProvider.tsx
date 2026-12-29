"use client";

import type { ReactNode } from "react";
import type { Session } from "next-auth";
import { SessionProvider } from "next-auth/react";

/**
 * Client-side session state for the header's account menu.
 *
 * `session` is what the server already knows (pages that call auth() pass it through SiteShell): the menu then
 * renders from the first HTML, with no "loading" gap and no request to /api/auth/session. `null` means signed out.
 * Left out (undefined) on statically built pages, which read it from /api/auth/session after load instead.
 */
export function AuthProvider({
  children,
  session,
}: {
  children: ReactNode;
  session?: Session | null;
}) {
  return <SessionProvider session={session}>{children}</SessionProvider>;
}
