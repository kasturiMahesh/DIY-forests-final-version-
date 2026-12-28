// Forgot password (server only).
//
// - The raw token is 32 random bytes (base64url). It exists only in the email link; the database keeps its SHA-256.
// - 30-minute lifetime, single use. A new request deletes the user's earlier unused tokens.
// - Resetting sets User.passwordChangedAt, which signs out every session that signed in before it (lib/auth.ts).
// - Nothing here ever reveals whether an email address has an account, and the raw token is never logged.
import { createHash, randomBytes } from "node:crypto";
import { MIN_PASSWORD_LENGTH, RESET_PATH, RESET_TOKEN_MINUTES } from "./auth-routes";
import { sendPasswordChangedEmail, sendPasswordResetEmail } from "./email";
import { hashPassword } from "./password";
import { prisma } from "./prisma";

export const MAX_PASSWORD_LENGTH = 200;

/** The one response for every forgot-password request, whether or not the email has an account. */
export const FORGOT_MESSAGE = `If an account exists for that email, we've sent a link to reset your password. It expires in ${RESET_TOKEN_MINUTES} minutes.`;

export const hashToken = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");

/** Raw tokens are 43 base64url characters; anything else is rejected before touching the database. */
const looksLikeToken = (raw: unknown): raw is string =>
  typeof raw === "string" && /^[A-Za-z0-9_-]{43}$/.test(raw);

const siteUrl = () =>
  (process.env.NEXTAUTH_URL ?? process.env.AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/**
 * Creates a token and emails the link, if `email` belongs to an account. Returns nothing either way. The email is
 * sent in the background (not awaited) so a known and an unknown address answer in a similar time.
 */
export async function requestPasswordReset(
  rawEmail: string,
  opts: { ip?: string | null; redirectTo?: string; now?: Date } = {},
): Promise<void> {
  const now = opts.now ?? new Date();
  const email = rawEmail.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true },
  });
  // Generate the token either way, so both paths do the same work.
  const raw = randomBytes(32).toString("base64url");
  if (!user) return;

  await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(raw),
        expiresAt: new Date(now.getTime() + RESET_TOKEN_MINUTES * 60_000),
        requestIp: opts.ip ?? null,
      },
    }),
  ]);

  const params = new URLSearchParams({ token: raw });
  if (opts.redirectTo && opts.redirectTo !== "/") params.set("redirect", opts.redirectTo);
  const link = `${siteUrl()}${RESET_PATH}?${params}`;
  void sendPasswordResetEmail({ to: user.email, name: user.name, link }).catch((err) =>
    console.error(
      "[password-reset] email failed for a reset request",
      err instanceof Error ? err.message : "",
    ),
  );
}

/** Whether a raw token can still be used (exists, unused, unexpired). Read-only. */
export async function isResetTokenUsable(raw: unknown, now = new Date()): Promise<boolean> {
  if (!looksLikeToken(raw)) return false;
  const t = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(raw) },
    select: { usedAt: true, expiresAt: true },
  });
  return !!t && !t.usedAt && t.expiresAt.getTime() > now.getTime();
}

export type ResetResult =
  { ok: true } | { ok: false; code: "invalid_token" | "weak_password"; message: string };

/**
 * Sets a new password with a token. One transaction: claim the token (a conditional UPDATE, so a token can only
 * ever be used once even by two parallel requests), change the password, set passwordChangedAt, and delete the
 * user's other unused tokens.
 */
export async function resetPasswordWithToken(
  raw: unknown,
  newPassword: unknown,
  now = new Date(),
): Promise<ResetResult> {
  if (
    typeof newPassword !== "string" ||
    newPassword.length < MIN_PASSWORD_LENGTH ||
    newPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return {
      ok: false,
      code: "weak_password",
      message: `Your password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }
  const invalid: ResetResult = {
    ok: false,
    code: "invalid_token",
    message: "This reset link is invalid or has expired. Please ask for a new one.",
  };
  if (!looksLikeToken(raw)) return invalid;
  const tokenHash = hashToken(raw);
  const passwordHash = await hashPassword(newPassword); // slow; done before the transaction opens

  const userId = await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return null;
    const token = await tx.passwordResetToken.findUniqueOrThrow({ where: { tokenHash } });
    await tx.user.update({
      where: { id: token.userId },
      data: { passwordHash, passwordChangedAt: now },
    });
    await tx.passwordResetToken.deleteMany({
      where: { userId: token.userId, usedAt: null },
    });
    return token.userId;
  });
  if (!userId) return invalid;

  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, name: true },
    });
    await sendPasswordChangedEmail({ to: user.email, name: user.name, at: now });
  } catch (err) {
    console.error("[password-reset] password changed but the notification failed", err);
  }
  return { ok: true };
}
