// CLI-ONLY:  ADMIN_EMAIL=... npm run admin:remove   (in the Docker image: node scripts/admin-remove.mjs)
// ADMIN_EMAIL loses its admin rights and becomes a normal customer account; every session it has is signed out.
// Refuses to remove the last admin. Env-driven (no terminal needed) and prints no secret. Exit code 0 only when
// the admin was removed; 1 when nothing was changed.
import { PrismaClient } from "@prisma/client";
import { adminEmailFromEnv, removeAdmin } from "../lib/admin-manage";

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
    const r = await removeAdmin(prisma, input.email);
    if (r.action === "refused") {
      console.error(r.message);
      process.exitCode = 1;
      return;
    }
    console.log(
      `${r.email} is no longer an admin (it is now a customer account) and all its sessions are signed out. ` +
        `${r.remaining} admin(s) left.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
