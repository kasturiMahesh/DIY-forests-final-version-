// Two-step sign-in for ADMIN accounts (customers are never asked).
//
// - Every admin password sign-in gets an AdminSignIn row; its id travels in the session JWT (lib/auth.ts). No
//   /admin page or admin action works until that row is verified (lib/admin.ts).
// - First time: setup. A secret is generated and stored encrypted (lib/totp-key.ts); the page shows it as a QR code
//   and as text. One correct code turns it on, verifies this sign-in, and returns 10 one-time recovery codes, shown
//   once. Only their SHA-256 hashes are stored.
// - Afterwards: a 6-digit code from the app (each code works once), or one unused recovery code.
// - Attempts are rate-limited per account. Codes and secrets are never logged.
import { createHash, randomInt } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { auditInTx, recordAdminAction } from "./admin-audit";
import { prisma as defaultDb } from "./prisma";
import { allow as defaultAllow, type AllowFn } from "./rate-limit";
import { generateTotpSecret, matchTotp, normaliseTotpInput, otpauthUri } from "./totp";
import { decryptTotpSecret, encryptTotpSecret } from "./totp-key";

/** Code attempts per account (setup and sign-in together) per window. */
export const TWO_FACTOR_ATTEMPTS = 5;
export const TWO_FACTOR_WINDOW_MS = 15 * 60 * 1000;
export const RECOVERY_CODE_COUNT = 10;
/** A sign-in older than this can no longer be verified (Auth.js sessions last 30 days). */
const SIGN_IN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// No 0/O, 1/I/L: easy to read back from paper.
const RECOVERY_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export interface TwoFactorDeps {
  db?: PrismaClient;
  allow?: AllowFn;
  now?: Date;
}

const deps = (d: TwoFactorDeps = {}) => ({
  db: d.db ?? defaultDb,
  allow: d.allow ?? defaultAllow,
  now: d.now ?? new Date(),
});

/** "abcde-fghjk" / "ABCDE FGHJK" -> "ABCDEFGHJK". */
export const normaliseRecoveryCode = (raw: string) => raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
export const hashRecoveryCode = (raw: string) =>
  createHash("sha256")
    .update(`diy-forests-recovery:${normaliseRecoveryCode(raw)}`)
    .digest("hex");

/** 10 random characters (about 49 bits), shown as XXXXX-XXXXX. */
export function generateRecoveryCode(): string {
  let s = "";
  for (let i = 0; i < 10; i++) s += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Called once per ADMIN password sign-in (lib/auth.ts). Returns the id that goes into the JWT. */
export async function startAdminSignIn(userId: string, d?: TwoFactorDeps): Promise<string> {
  const { db, now } = deps(d);
  // Housekeeping: this admin's sign-ins too old to still have a session.
  await db.adminSignIn.deleteMany({
    where: { userId, createdAt: { lt: new Date(now.getTime() - SIGN_IN_MAX_AGE_MS) } },
  });
  const row = await db.adminSignIn.create({ data: { userId }, select: { id: true } });
  return row.id;
}

export type SecondStepState =
  | { state: "verified" }
  | { state: "setup" } // two-step sign-in is not set up yet
  | { state: "code" } // set up: asks for a code
  | { state: "invalid" }; // no usable sign-in (missing, someone else's, or too old): sign in again

/** Where an admin session stands. Cheap: one indexed read. */
export async function secondStepState(
  userId: string,
  signInId: string | undefined,
  d?: TwoFactorDeps,
): Promise<SecondStepState> {
  const { db, now } = deps(d);
  if (!signInId) return { state: "invalid" };
  const row = await db.adminSignIn.findUnique({
    where: { id: signInId },
    select: {
      userId: true,
      createdAt: true,
      verifiedAt: true,
      user: { select: { totpEnabledAt: true } },
    },
  });
  if (!row || row.userId !== userId) return { state: "invalid" };
  if (row.verifiedAt) return { state: "verified" };
  if (now.getTime() - row.createdAt.getTime() > SIGN_IN_MAX_AGE_MS) return { state: "invalid" };
  return { state: row.user.totpEnabledAt ? "code" : "setup" };
}

/**
 * The secret to show on the setup page (generated and stored on first call, then the same one until setup
 * finishes, so reloading the page does not break an app that already scanned it). Null if already set up.
 */
export async function pendingSetup(
  userId: string,
  d?: TwoFactorDeps,
): Promise<{ secret: string; uri: string } | null> {
  const { db } = deps(d);
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, totpSecretEnc: true, totpEnabledAt: true },
  });
  if (user.totpEnabledAt) return null;
  let secret: string;
  if (user.totpSecretEnc) {
    try {
      secret = decryptTotpSecret(user.totpSecretEnc);
    } catch {
      secret = ""; // made with another ADMIN_TOTP_KEY: start again with a new one
    }
  } else secret = "";
  if (!secret) {
    secret = generateTotpSecret();
    // Only fill it in while setup has not finished (two tabs: both end up showing the same stored secret).
    await db.user.updateMany({
      where: { id: userId, totpEnabledAt: null },
      data: { totpSecretEnc: encryptTotpSecret(secret), totpLastStep: null },
    });
    const again = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { totpSecretEnc: true, totpEnabledAt: true },
    });
    if (again.totpEnabledAt || !again.totpSecretEnc) return null;
    secret = decryptTotpSecret(again.totpSecretEnc);
  }
  return { secret, uri: otpauthUri(secret, user.email) };
}

export type SecondStepResult =
  | { ok: true; method: "totp" | "recovery"; recoveryCodes?: string[]; recoveryCodesLeft: number }
  | { ok: false; status: 400 | 401 | 409 | 429; error: string };

const WRONG: SecondStepResult = {
  ok: false,
  status: 400,
  error: "That code is not right. Check the time on your phone and try the newest code.",
};
const SIGN_IN_AGAIN: SecondStepResult = {
  ok: false,
  status: 401,
  error: "This sign-in has expired. Sign in again.",
};
const TOO_MANY: SecondStepResult = {
  ok: false,
  status: 429,
  error: "Too many attempts. Wait 15 minutes and try again.",
};

async function usableSignIn(db: PrismaClient, userId: string, signInId: string, now: Date) {
  const row = await db.adminSignIn.findUnique({ where: { id: signInId } });
  if (!row || row.userId !== userId) return null;
  if (now.getTime() - row.createdAt.getTime() > SIGN_IN_MAX_AGE_MS) return null;
  return row;
}

/** Accepts the code only if its step is newer than the last one used (atomic: two tabs can't both use it). */
async function claimTotpStep(db: PrismaClient, userId: string, step: number): Promise<boolean> {
  const r = await db.$executeRaw`
    UPDATE "User" SET "totpLastStep" = ${step}
    WHERE "id" = ${userId} AND ("totpLastStep" IS NULL OR "totpLastStep" < ${step})`;
  return r === 1;
}

/** First code after setup: turns two-step sign-in on, verifies this sign-in, returns the recovery codes. */
export async function confirmSetup(
  userId: string,
  signInId: string,
  code: string,
  d?: TwoFactorDeps,
): Promise<SecondStepResult> {
  const { db, allow, now } = deps(d);
  if (!(await usableSignIn(db, userId, signInId, now))) return SIGN_IN_AGAIN;
  if (
    !(await allow(`2fa:user:${userId}`, TWO_FACTOR_ATTEMPTS, TWO_FACTOR_WINDOW_MS, now.getTime()))
  )
    return TOO_MANY;
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, totpSecretEnc: true, totpEnabledAt: true, totpLastStep: true },
  });
  if (user.totpEnabledAt) {
    return {
      ok: false,
      status: 409,
      error: "Two-step sign-in is already set up. Enter a code instead.",
    };
  }
  if (!user.totpSecretEnc)
    return { ok: false, status: 409, error: "Reload the page to start setup." };
  let secret: string;
  try {
    secret = decryptTotpSecret(user.totpSecretEnc);
  } catch {
    return { ok: false, status: 409, error: "Reload the page to start setup again." };
  }
  const step = matchTotp(secret, code, now.getTime(), user.totpLastStep);
  if (step === null || !(await claimTotpStep(db, userId, step))) return WRONG;

  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  const enabled = await db.$transaction(async (tx) => {
    const r = await tx.user.updateMany({
      where: { id: userId, totpEnabledAt: null, totpSecretEnc: user.totpSecretEnc },
      data: { totpEnabledAt: now },
    });
    if (r.count !== 1) return false;
    await tx.adminRecoveryCode.deleteMany({ where: { userId } });
    await tx.adminRecoveryCode.createMany({
      data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })),
    });
    await tx.adminSignIn.update({ where: { id: signInId }, data: { verifiedAt: now } });
    const actor = { id: userId, email: user.email };
    await auditInTx(tx, {
      actor,
      action: "TWO_FACTOR_SETUP",
      detail: `Authenticator added; ${RECOVERY_CODE_COUNT} recovery codes issued`,
    });
    await auditInTx(tx, {
      actor,
      action: "SIGN_IN",
      detail: "Password and authenticator code (first setup)",
    });
    return true;
  });
  if (!enabled)
    return { ok: false, status: 409, error: "Setup changed meanwhile. Reload the page." };
  return { ok: true, method: "totp", recoveryCodes: codes, recoveryCodesLeft: codes.length };
}

/** Every later sign-in: a code from the app, or one unused recovery code. */
export async function verifySecondStep(
  userId: string,
  signInId: string,
  input: string,
  d?: TwoFactorDeps,
): Promise<SecondStepResult> {
  const { db, allow, now } = deps(d);
  const signIn = await usableSignIn(db, userId, signInId, now);
  if (!signIn) return SIGN_IN_AGAIN;
  const left = () => db.adminRecoveryCode.count({ where: { userId, usedAt: null } });
  if (signIn.verifiedAt) return { ok: true, method: "totp", recoveryCodesLeft: await left() };
  if (
    !(await allow(`2fa:user:${userId}`, TWO_FACTOR_ATTEMPTS, TWO_FACTOR_WINDOW_MS, now.getTime()))
  )
    return TOO_MANY;
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, totpSecretEnc: true, totpEnabledAt: true, totpLastStep: true },
  });
  if (!user.totpEnabledAt || !user.totpSecretEnc) {
    return {
      ok: false,
      status: 409,
      error: "Two-step sign-in is not set up yet. Reload the page.",
    };
  }

  let method: "totp" | "recovery";
  if (normaliseTotpInput(input)) {
    let secret: string;
    try {
      secret = decryptTotpSecret(user.totpSecretEnc);
    } catch {
      // Wrong ADMIN_TOTP_KEY: only a recovery code (or admin:reset-2fa) can get this admin in.
      console.error(
        "[2fa] an admin's TOTP secret could not be decrypted (has ADMIN_TOTP_KEY changed?)",
      );
      return WRONG;
    }
    const step = matchTotp(secret, input, now.getTime(), user.totpLastStep);
    if (step === null || !(await claimTotpStep(db, userId, step))) return WRONG;
    method = "totp";
  } else {
    if (normaliseRecoveryCode(input).length !== 10) return WRONG;
    const used = await db.adminRecoveryCode.updateMany({
      where: { userId, codeHash: hashRecoveryCode(input), usedAt: null },
      data: { usedAt: now },
    });
    if (used.count !== 1) return WRONG;
    method = "recovery";
  }
  await db.adminSignIn.update({ where: { id: signInId }, data: { verifiedAt: now } });
  const recoveryCodesLeft = await left();
  await recordAdminAction(
    {
      actor: { id: userId, email: user.email },
      action: "SIGN_IN",
      detail:
        method === "totp"
          ? "Password and authenticator code"
          : `Password and a recovery code (${recoveryCodesLeft} left)`,
    },
    db,
  );
  return { ok: true, method, recoveryCodesLeft };
}

export type ResetResult =
  { action: "reset"; email: string; wasEnabled: boolean } | { action: "refused"; message: string };

/**
 * npm run admin:reset-2fa: forgets the admin's authenticator secret and recovery codes, so the next sign-in sets
 * two-step sign-in up again. Also signs out every session the admin has (the old phone might be in someone else's
 * hands).
 */
export async function resetTwoFactor(email: string, d?: TwoFactorDeps): Promise<ResetResult> {
  const { db, now } = deps(d);
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { email },
      select: { id: true, role: true, totpEnabledAt: true },
    });
    if (!user)
      return {
        action: "refused",
        message: `There is no account for ${email}. Nothing was changed.`,
      };
    if (user.role !== "ADMIN")
      return { action: "refused", message: `${email} is not an admin. Nothing was changed.` };
    await tx.user.update({
      where: { id: user.id },
      data: {
        totpSecretEnc: null,
        totpEnabledAt: null,
        totpLastStep: null,
        passwordChangedAt: now,
      },
    });
    await tx.adminRecoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.adminSignIn.deleteMany({ where: { userId: user.id } });
    await auditInTx(tx, {
      actor: null,
      action: "TWO_FACTOR_RESET",
      detail: `${email}: authenticator and recovery codes forgotten; all sessions signed out (npm run admin:reset-2fa)`,
    });
    return { action: "reset", email, wasEnabled: !!user.totpEnabledAt };
  });
}
