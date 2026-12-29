// The Auth.js jwt callback's logic (lib/auth.ts), kept separate so it can be tested without a running server.
import type { JWT } from "@auth/core/jwt";
import type { User } from "next-auth";
import { startAdminSignIn } from "./admin-two-factor";
import { isSessionStillValid } from "./session-check";

/**
 * At sign-in (`user` present): copy id + role into the token and stamp the sign-in time; an ADMIN also gets an
 * AdminSignIn row, whose second step (authenticator code) must be done before any admin page or action works.
 * On every later request: null (signed out) if the password changed since, the account is gone, or it is an ADMIN
 * token without an AdminSignIn id (signed in before two-step sign-in existed: sign in again, then the code).
 */
export async function refreshAuthToken(token: JWT, user?: User): Promise<JWT | null> {
  if (user) {
    token.id = user.id;
    token.role = user.role;
    token.signedInAt = Date.now();
    if (user.role === "ADMIN" && user.id) token.adminSignInId = await startAdminSignIn(user.id);
    return token;
  }
  if (!token.id) return token;
  if (token.role === "ADMIN" && !token.adminSignInId) return null;
  return (await isSessionStillValid(token.id, token.signedInAt)) ? token : null;
}
