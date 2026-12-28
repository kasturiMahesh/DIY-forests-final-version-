// Container entrypoint (bundled to /app/scripts/docker-entrypoint.mjs by the Dockerfile).
//
//   1. Check the production configuration (lib/env-check.ts): a bad config fails before anything else runs.
//   2. `prisma migrate deploy`, holding a PostgreSQL advisory lock so that when several containers start at
//      once (a deploy of 3 copies), exactly one migrates and the others wait, then find nothing to do.
//   3. Start the Next.js server in THIS process (so tini's SIGTERM reaches it directly).
//
// SKIP_MIGRATIONS=true skips step 2 (e.g. a one-off task that must not touch the schema).
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { assertProductionEnv } from "../lib/env-check";

/** Any fixed 64-bit number shared by every copy of the app: the advisory lock id for migrations. */
const MIGRATE_LOCK_ID = 7_302_640_518_221n;
const LOCK_WAIT_MS = Number(process.env.MIGRATE_LOCK_TIMEOUT_MS ?? 10 * 60_000);
const APP_DIR = process.cwd();

const log = (msg: string) => console.log(`[entrypoint] ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function runMigrateDeploy(): Promise<void> {
  const cli = path.join(APP_DIR, "prisma-cli", "node_modules", "prisma", "build", "index.js");
  const schema = path.join(APP_DIR, "prisma", "schema.prisma");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "migrate", "deploy", "--schema", schema], {
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code, signal) =>
      code === 0
        ? resolve()
        : reject(new Error(`prisma migrate deploy failed (${signal ?? `exit code ${code}`})`)),
    );
  });
}

async function migrateWithLock() {
  // A session-level advisory lock belongs to ONE connection: force a single-connection pool so the lock and
  // the unlock run on the same session.
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set("connection_limit", "1");
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    const started = Date.now();
    let lastLog = 0;
    for (;;) {
      const [row] = await db.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_lock(CAST(${MIGRATE_LOCK_ID} AS bigint)) AS locked`;
      if (row?.locked) break;
      if (Date.now() - started > LOCK_WAIT_MS) {
        throw new Error(`gave up waiting ${LOCK_WAIT_MS / 1000}s for the migration lock`);
      }
      if (Date.now() - lastLog > 10_000) {
        log("another container is migrating; waiting for it to finish");
        lastLog = Date.now();
      }
      await sleep(2_000);
    }
    log("migration lock acquired; running prisma migrate deploy");
    try {
      await runMigrateDeploy();
    } finally {
      await db.$queryRaw`SELECT pg_advisory_unlock(CAST(${MIGRATE_LOCK_ID} AS bigint))`;
    }
    log("migrations are up to date");
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  try {
    assertProductionEnv();
  } catch (err) {
    console.error(`\n[entrypoint] ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  if (process.env.SKIP_MIGRATIONS === "true") {
    log("SKIP_MIGRATIONS=true: not running migrations");
  } else {
    try {
      await migrateWithLock();
    } catch (err) {
      console.error(`[entrypoint] ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
  }
  log("starting the server");
  await import(pathToFileURL(path.join(APP_DIR, "server.js")).href);
}

void main();
