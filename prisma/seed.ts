// Seed entry point (package.json "prisma.seed"; run with `npm run db:seed`).
// Creates exactly one UPCOMING webinar session so there is something real to book until the admin portal
// (Phase B4) can create sessions. Idempotent: running it again leaves an existing session untouched.
// Admin users are created ONLY through `npx tsx scripts/create-admin.ts` (CLI), never here or over HTTP.

import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile(".env.local"); // `prisma db seed` does not load .env.local itself
} catch {
  // DATABASE_URL may already be set in the environment
}

const SEED_SESSION_ID = "seed-monthly-webinar-2026-12";

async function main() {
  const prisma = new PrismaClient();
  try {
    const session = await prisma.webinarSession.upsert({
      where: { id: SEED_SESSION_ID },
      update: {}, // never overwrite an existing (possibly edited) session
      create: {
        id: SEED_SESSION_ID,
        title: "Monthly Webinar: Introduction to the Miyawaki Method",
        startsAt: new Date("2026-12-15T13:00:00Z"), // Tue 15 Dec 2026, 6:30 PM IST
        pricePaise: 14_900, // India: Rs 149.00 before 18% GST
        priceUsdCents: 999, // International: flat $9.99, no GST
        capacity: 40,
        status: "UPCOMING",
      },
    });
    console.log(
      `Webinar session ready: ${session.id} (${session.title}, capacity ${session.capacity})`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
