// Whether a signed-in session (JWT) is still valid against the database. Used by the Auth.js jwt callback on every
// request; kept framework-free so it can be tested directly.
import { prisma } from "./prisma";

/**
 * False when the account is gone, or its password changed after this session signed in (`signedInAt`, ms). Tokens
 * from before the sign-in stamp existed pass `undefined` and count as signed in at time 0.
 */
export async function isSessionStillValid(
  userId: string,
  signedInAt: number | undefined,
): Promise<boolean> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordChangedAt: true },
  });
  if (!row) return false;
  return !row.passwordChangedAt || row.passwordChangedAt.getTime() <= (signedInAt ?? 0);
}
