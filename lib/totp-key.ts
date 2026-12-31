// Encryption at rest for admins' TOTP secrets: AES-256-GCM with the key in ADMIN_TOTP_KEY (32 random bytes, as
// 64 hex characters or base64). A database dump alone therefore does not reveal anyone's authenticator secret.
// Stored format: "v1.<iv>.<auth tag>.<ciphertext>" (base64url). Never logs the key, a secret or a code.
//
// ADMIN_TOTP_KEY is required in production while ADMIN_TWO_STEP=on (lib/env-check.ts, lib/admin-two-step.ts). In
// development and tests, if it is not set, a key is derived from NEXTAUTH_SECRET so local sign-in works without
// extra setup. Changing the key makes every stored
// secret unreadable: those admins then need `npm run admin:reset-2fa`.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

type Env = Record<string, string | undefined>;

/** The key bytes from ADMIN_TOTP_KEY, or null if it is not a valid 32-byte key. */
export function parseTotpKey(raw: string | undefined): Buffer | null {
  const v = raw?.trim() ?? "";
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, "hex");
  if (/^[A-Za-z0-9+/_-]{43}=?$/.test(v)) {
    const b = Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (b.length === 32) return b;
  }
  return null;
}

/** The problem with ADMIN_TOTP_KEY as a sentence (never the value), or null. */
export function totpKeyProblem(env: Env = process.env): string | null {
  if (!env.ADMIN_TOTP_KEY?.trim()) {
    return "ADMIN_TOTP_KEY must be set: 32 random bytes as 64 hex characters (openssl rand -hex 32). It encrypts admins' two-step sign-in secrets.";
  }
  if (!parseTotpKey(env.ADMIN_TOTP_KEY)) {
    return "ADMIN_TOTP_KEY must be 32 bytes, written as 64 hex characters (openssl rand -hex 32) or base64.";
  }
  return null;
}

function key(env: Env = process.env): Buffer {
  const k = parseTotpKey(env.ADMIN_TOTP_KEY);
  if (k) return k;
  if (env.ADMIN_TOTP_KEY?.trim()) throw new Error(totpKeyProblem(env)!);
  const fallback = env.AUTH_SECRET ?? env.NEXTAUTH_SECRET;
  if (env.NODE_ENV === "production" || !fallback) throw new Error(totpKeyProblem(env)!);
  // Development only: a key derived from the session secret.
  return Buffer.from(hkdfSync("sha256", fallback, "diy-forests", "admin-totp-key-dev", 32));
}

const b64 = (b: Buffer) => b.toString("base64url");

export function encryptTotpSecret(secret: string, env: Env = process.env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(env), iv);
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", b64(iv), b64(cipher.getAuthTag()), b64(data)].join(".");
}

/** Throws if the value was not made with this key (or was changed). */
export function decryptTotpSecret(stored: string, env: Env = process.env): string {
  const [v, iv, tag, data] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unknown TOTP secret format.");
  const decipher = createDecipheriv("aes-256-gcm", key(env), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
