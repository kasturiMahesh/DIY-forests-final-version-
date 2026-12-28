// Prepares the TEST database before `npm test`: a separate database named <dev db>_test on the same local server,
// created if missing and migrated with `prisma migrate deploy`. The development database is never touched.
// Run via `npm test` (which loads .env.local first).
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

export function testDatabaseUrl(devUrl) {
  const u = new URL(devUrl);
  const db = u.pathname.replace(/^\//, "");
  if (!db) throw new Error("DATABASE_URL has no database name");
  u.pathname = `/${db.endsWith("_test") ? db : `${db}_test`}`;
  return u.toString();
}

const devUrl = process.env.TEST_DATABASE_URL ? null : process.env.DATABASE_URL;
const url = process.env.TEST_DATABASE_URL ?? testDatabaseUrl(devUrl ?? "");
const dbName = new URL(url).pathname.slice(1);
if (!/_test$/.test(dbName))
  throw new Error(`Refusing to use "${dbName}" for tests: the name must end in _test`);

// Create the database from the server's maintenance database.
const admin = new URL(url);
admin.pathname = "/postgres";
const pg = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
const exists = await pg.$queryRaw`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
if (!exists.length) {
  await pg.$executeRawUnsafe(`CREATE DATABASE "${dbName.replace(/"/g, "")}"`);
  console.log(`[test-db] created ${dbName}`);
}
await pg.$disconnect();

execFileSync(process.execPath, ["./node_modules/prisma/build/index.js", "migrate", "deploy"], {
  env: { ...process.env, DATABASE_URL: url },
  stdio: ["ignore", "ignore", "inherit"],
});
console.log(`[test-db] ${dbName} migrated`);
