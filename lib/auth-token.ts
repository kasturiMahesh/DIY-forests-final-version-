// The Auth.js jwt callback's logic (lib/auth.ts), kept separate so it can be tested without a running server.
import type { JWT } from "@auth/core/jwt";
import type { User } from "next-auth";
import { recordAdminAction } from "./admin-audit";
import { startAdminSignIn } from "./admin-two-factor";
import { adminTwoStepEnabled } from "./admin-two-step";
import { isSessionStillValid } from "./session-check";

/**
 * At sign-in (`user` present): copy id + role into the token and stamp the sign-in time; an ADMIN also gets an
 * AdminSignIn row, whose second step (authenticator code) must be done before any admin page or action works.
 * On every later request: null (signed out) if the password changed since, the account is gone, or it is an ADMIN
 * token without an AdminSignIn id (signed in before two-step sign-in existed: sign in again, then the code).
 *
 * While ADMIN_TWO_STEP is off (lib/admin-two-step.ts) no AdminSignIn row is made, the sign-in itself goes into the
 * admin audit log (with the switch on, the second step records it), and admin tokens need no AdminSignIn id. When
 * it is switched on again, tokens made while it was off have none, so those admins sign in again and are asked
 * for a code.
 */
export async function refreshAuthToken(token: JWT, user?: User): Promise<JWT | null> {
  if (user) {
    token.id = user.id;
    token.role = user.role;
    token.signedInAt = Date.now();
    if (user.role === "ADMIN" && user.id) {
      if (adminTwoStepEnabled()) token.adminSignInId = await startAdminSignIn(user.id);
      else {
        await recordAdminAction({
          actor: { id: user.id, email: user.email ?? "" },
          action: "SIGN_IN",
          detail: "Password only (two-step sign-in is off)",
        });
      }
    }
    return token;
  }
  if (!token.id) return token;
  if (token.role === "ADMIN" && !token.adminSignInId && adminTwoStepEnabled()) return null;
  return (await isSessionStillValid(token.id, token.signedInAt)) ? token : null;
}
