// CLI-ONLY:  npm run admin:list   (locally: tsx; in the Docker image: node scripts/admin-list.mjs)
// Lists the ADMIN accounts: email, name, created, last sign-in, two-step sign-in on/off. Reads nothing from the terminal and prints no
// secret, so it runs as a one-off ECS task (docs/DEPLOYMENT.md).
import { PrismaClient } from "@prisma/client";
import { formatAdminList, listAdmins } from "../lib/admin-manage";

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
  const prisma = new PrismaClient();
  try {
    for (const line of formatAdminList(await listAdmins(prisma))) console.log(line);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
