// CLI-ONLY:  ADMIN_EMAIL=... npm run admin:reset-2fa   (in the Docker image: node scripts/admin-reset-2fa.mjs)
// For an admin who lost their authenticator (and recovery codes): forgets the TOTP secret and recovery codes and
// signs out every session of that admin. Their next sign-in sets two-step sign-in up again. Env-driven (no
// terminal needed) and prints no secret. Exit code 0 only when it was reset; 1 when nothing was changed.
import { PrismaClient } from "@prisma/client";
import { adminEmailFromEnv } from "../lib/admin-manage";
import { resetTwoFactor } from "../lib/admin-two-factor";

try {
  process.loadEnvFile(".env.local"); // tsx does not load env files itself; absent in the container
} catch {
  // fall through: DATABASE_URL may already be set in the environment
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Create .env.local first (see .env.example).");
    process.exit(1);
  }
  const input = adminEmailFromEnv();
  if ("problem" in input) {
    console.error(input.problem);
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const r = await resetTwoFactor(input.email, { db: prisma });
    if (r.action === "refused") {
      console.error(r.message);
      process.exitCode = 1;
      return;
    }
    console.log(
      `Two-step sign-in for ${r.email} was ${r.wasEnabled ? "reset" : "not set up yet; nothing to forget"}. ` +
        "All its sessions are signed out; the next sign-in sets it up again with a new QR code.",
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
