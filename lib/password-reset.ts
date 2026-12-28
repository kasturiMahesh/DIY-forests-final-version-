// Forgot password (server only).
//
// - The raw token is 32 random bytes (base64url). It exists only in the email link; the database keeps its SHA-256.
// - 30-minute lifetime, single use. A new request deletes the user's earlier unused tokens.
// - Resetting sets User.passwordChangedAt, which signs out every session that signed in before it (lib/auth.ts).
// - Nothing here ever reveals whether an email address has an account, and the raw token is never logged.
import { createHash, randomBytes } from "node:crypto";
import { MIN_PASSWORD_LENGTH, RESET_PATH, RESET_TOKEN_MINUTES, safeRedirect } from "./auth-routes";
import { allow } from "./rate-limit";
import { sendPasswordChangedEmail, sendPasswordResetEmail } from "./email";
import { hashPassword } from "./password";
import { prisma } from "./prisma";

export const MAX_PASSWORD_LENGTH = 200;
/** POST /api/account/reset-password attempts per IP per window (change password uses the same limit). */
export const RESET_PER_IP = 20;
export const RESET_WINDOW_MS = 15 * 60_000;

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
  void sendPasswordResetEmail({ to: user.email, name: user.name, link, userId: user.id }).catch(
    (err) =>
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

  const userId = await prisma.$transaction(
    async (tx) => {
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
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
  if (!userId) return invalid;

  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, name: true },
    });
    await sendPasswordChangedEmail({ to: user.email, name: user.name, at: now, userId });
  } catch (err) {
    console.error("[password-reset] password changed but the notification failed", err);
  }
  return { ok: true };
}

// ---------- POST /api/account/forgot-password ----------

const FORGOT_WINDOW_MS = 15 * 60_000;
export const FORGOT_PER_EMAIL = 3;
export const FORGOT_PER_IP = 10;
/** Every forgot-password answer takes at least this long (plus jitter), known email or not. */
export const FORGOT_MIN_RESPONSE_MS = 700;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * The whole forgot-password request: validation, per-IP and per-email limits, the token, and the padded timing.
 * Always the same message for known and unknown emails. `minMs` exists for tests.
 */
export async function handleForgotPassword(
  body: { email?: unknown; redirect?: unknown },
  ctx: { ip: string | null; minMs?: number },
): Promise<{
  status: number;
  body: { ok: boolean; message?: string; errors?: { email: string } };
}> {
  const started = Date.now();
  const pad = async () => {
    const min = ctx.minMs ?? FORGOT_MIN_RESPONSE_MS;
    const wait = min + Math.floor(Math.random() * 120) - (Date.now() - started);
    if (min > 0 && wait > 0) await new Promise((r) => setTimeout(r, wait));
  };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return {
      status: 400,
      body: { ok: false, errors: { email: "Please enter a valid email address." } },
    };
  }
  const ipOk = await allow(`forgot:ip:${ctx.ip ?? "unknown"}`, FORGOT_PER_IP, FORGOT_WINDOW_MS);
  const emailOk = await allow(`forgot:email:${email}`, FORGOT_PER_EMAIL, FORGOT_WINDOW_MS);
  if (!ipOk || !emailOk) {
    await pad();
    return {
      status: 429,
      body: { ok: false, message: "Too many requests. Please wait 15 minutes and try again." },
    };
  }
  try {
    await requestPasswordReset(email, {
      ip: ctx.ip,
      redirectTo: safeRedirect(typeof body.redirect === "string" ? body.redirect : null),
    });
  } catch (err) {
    // Same answer as success: an error must not become a way to tell accounts apart.
    console.error("[forgot-password] failed", err instanceof Error ? err.message : err);
  }
  await pad();
  return { status: 200, body: { ok: true, message: FORGOT_MESSAGE } };
}
