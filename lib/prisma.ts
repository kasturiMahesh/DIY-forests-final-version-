import { PrismaClient } from "@prisma/client";

// One shared client per process. Kept on globalThis in every environment: in development so hot reloads do
// not open a new pool each time, and in production because Next bundles instrumentation.ts and each route
// separately, so a module-level client alone would give the startup warm-up its own, unused pool.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

globalForPrisma.prisma = prisma;
