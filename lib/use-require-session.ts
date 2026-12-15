"use client";

import { useCallback } from "react";
import { getSession } from "next-auth/react";
import { signInUrl } from "./auth-routes";

/**
 * Returns `requireSession(returnTo)`: resolves true when the visitor is signed in. Otherwise it sends them
 * to the sign-in page (which returns them to `returnTo` afterwards) and resolves false.
 * It always asks the server (/api/auth/session) instead of trusting the cached client state, so a session
 * that expired or ended in another tab mid-flow is caught at each gate (reserve, checkout, submit).
 */
export function useRequireSession() {
  return useCallback(async (returnTo: string): Promise<boolean> => {
    if (await getSession()) return true;
    window.location.assign(signInUrl(returnTo));
    return false;
  }, []);
}
