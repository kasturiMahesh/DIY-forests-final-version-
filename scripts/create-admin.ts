// CLI-ONLY admin provisioning:  npx tsx scripts/create-admin.ts   (or: npm run admin:create)
//
// This is the ONLY way to create an ADMIN user. There is deliberately no HTTP route, API endpoint or UI
// that can create or promote a user to ADMIN, and none must ever be added.

import { PrismaClient } from "@prisma/client";
import { createInterface } from "node:readline";
import { hashPassword } from "../lib/password";

try {
  process.loadEnvFile(".env.local"); // tsx does not load env files itself
} catch {
  // fall through: DATABASE_URL may already be set in the shell
}

const MIN_PASSWORD = 12;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// One readline interface for the whole session (a new one per question would drop buffered lines,
// which breaks pasted / piped input). Lines are queued, so answers can arrive before they are asked for.
const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: process.stdin.isTTY,
});
const queued: string[] = [];
const waiting: ((line: string) => void)[] = [];
let muted = false;
rl.on("line", (line) => (waiting.length ? waiting.shift()!(line) : queued.push(line)));
rl.on("close", () => waiting.splice(0).forEach((w) => w("")));
// While muted, readline's echo of typed characters is suppressed (used for passwords).
(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
  if (!muted) process.stdout.write(s);
};

function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  muted = hidden;
  return new Promise((resolve) => {
    const done = (line: string) => {
      if (hidden && process.stdin.isTTY) process.stdout.write("\n");
      muted = false;
      resolve(line);
    };
    const next = queued.shift();
    if (next !== undefined) done(next);
    else waiting.push(done);
  });
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Create .env.local first (see .env.example).");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const email = (await ask("Admin email: ")).trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new Error("That is not a valid email address.");

    const name = (await ask("Display name (optional): ")).trim() || null;

    const password = await ask(`Password (min ${MIN_PASSWORD} characters): `, true);
    if (password.length < MIN_PASSWORD)
      throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
    const confirm = await ask("Confirm password: ", true);
    if (confirm !== password) throw new Error("Passwords do not match.");

    if (await prisma.user.findUnique({ where: { email } })) {
      throw new Error("A user with that email already exists. Nothing was changed.");
    }

    const user = await prisma.user.create({
      data: { email, name, passwordHash: await hashPassword(password), role: "ADMIN" },
    });
    console.log(`Created ADMIN user ${user.email} (id ${user.id}).`);
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
