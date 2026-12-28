// Change password for a signed-in user (server only). POST /api/account/change-password calls handleChangePassword.
//
// - Needs the current password. The new one follows the reset rules (MIN_PASSWORD_LENGTH to MAX_PASSWORD_LENGTH)
//   and must differ from the current one.
// - Rate limits: the reset limit per IP (RESET_PER_IP per 15 minutes), plus CHANGE_PER_USER per account, so the
//   current password cannot be guessed from many addresses. Every attempt that reaches the password check counts.
// - Success sets passwordChangedAt (every session signed in before it is signed out, lib/auth.ts, including this
//   one: the page signs back in with the new password), deletes unused forgot-password links, and emails the owner.
// - Passwords are never logged.
import { MIN_PASSWORD_LENGTH } from "./auth-routes";
import { sendPasswordChangedEmail } from "./email";
import { hashPassword, verifyPassword } from "./password";
import { MAX_PASSWORD_LENGTH, RESET_PER_IP, RESET_WINDOW_MS } from "./password-reset";
import { prisma } from "./prisma";
import { allow } from "./rate-limit";

export const CHANGE_PER_USER = 10;

type Field = "current" | "password" | "confirm";
export type ChangeResponse = {
  status: number;
  body: { ok: boolean; message?: string; errors?: Partial<Record<Field, string>> };
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function handleChangePassword(
  raw: { current?: unknown; password?: unknown; confirm?: unknown },
  ctx: { userId: string; ip: string | null; now?: Date },
): Promise<ChangeResponse> {
  const now = ctx.now ?? new Date();
  const current = str(raw.current);
  const password = str(raw.password);
  const confirm = str(raw.confirm);

  const errors: Partial<Record<Field, string>> = {};
  if (!current) errors.current = "Please enter your current password.";
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)
    errors.password = `Your password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`;
  else if (password === current)
    errors.password = "Your new password must be different from the current one.";
  if (confirm !== password) errors.confirm = "The two passwords do not match.";
  if (Object.keys(errors).length) return { status: 400, body: { ok: false, errors } };

  const ipOk = await allow(
    `change:ip:${ctx.ip ?? "unknown"}`,
    RESET_PER_IP,
    RESET_WINDOW_MS,
    now.getTime(),
  );
  const userOk = await allow(
    `change:user:${ctx.userId}`,
    CHANGE_PER_USER,
    RESET_WINDOW_MS,
    now.getTime(),
  );
  if (!ipOk || !userOk) {
    return {
      status: 429,
      body: { ok: false, message: "Too many attempts. Please wait 15 minutes and try again." },
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: ctx.userId },
    select: { id: true, email: true, name: true, passwordHash: true },
  });
  if (!user) return { status: 401, body: { ok: false, message: "Please sign in again." } };
  if (!(await verifyPassword(current, user.passwordHash))) {
    return {
      status: 400,
      body: { ok: false, errors: { current: "That isn't your current password." } },
    };
  }

  const passwordHash = await hashPassword(password);
  // Conditional on the hash we verified, so two changes racing each other cannot both win.
  const changed = await prisma.$transaction(async (tx) => {
    const r = await tx.user.updateMany({
      where: { id: user.id, passwordHash: user.passwordHash },
      data: { passwordHash, passwordChangedAt: now },
    });
    if (r.count !== 1) return false;
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
    return true;
  });
  if (!changed) {
    return {
      status: 409,
      body: {
        ok: false,
        message: "Your password was just changed elsewhere. Please sign in again.",
      },
    };
  }

  try {
    await sendPasswordChangedEmail({ to: user.email, name: user.name, at: now, userId: user.id });
  } catch (err) {
    console.error(
      "[change-password] password changed but the notification failed",
      err instanceof Error ? err.message : "",
    );
  }
  return { status: 200, body: { ok: true } };
}
