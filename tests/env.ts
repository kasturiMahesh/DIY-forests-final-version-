// Imported FIRST by tests/helpers.ts (before anything that loads lib/prisma.ts): points DATABASE_URL at the _test
// database, so the tests can never write to the development database.
import path from "node:path";

function testDatabaseUrl(devUrl: string) {
  const u = new URL(devUrl);
  const db = u.pathname.replace(/^\//, "");
  u.pathname = `/${db.endsWith("_test") ? db : `${db}_test`}`;
  // On Windows "localhost" tries IPv6 (::1) first; Docker publishes Postgres on 127.0.0.1 only, so every NEW
  // connection waits ~2 s for the fallback. The timing tests need real connection times.
  if (u.hostname === "localhost") u.hostname = "127.0.0.1";
  return u.toString();
}
const url = process.env.TEST_DATABASE_URL ?? testDatabaseUrl(process.env.DATABASE_URL ?? "");
if (!/_test$/.test(new URL(url).pathname)) throw new Error("Tests must use a *_test database");
process.env.DATABASE_URL = url;
process.env.PAYMENT_GATEWAY_MODE = "simulated";
process.env.NEXTAUTH_URL = "http://localhost:3000";
// A fixed key for encrypting admins' TOTP secrets in tests (never a real one).
process.env.ADMIN_TOTP_KEY = "a1".repeat(32);
// The two-step tests run with admin two-step sign-in ON; tests/admin-two-step-switch.test.ts switches it off.
process.env.ADMIN_TWO_STEP = "on";
export const OUTBOX = path.join(process.cwd(), "tmp", `test-emails-${process.pid}`);
process.env.EMAIL_OUTBOX_DIR = OUTBOX;
