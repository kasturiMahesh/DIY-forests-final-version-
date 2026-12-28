// CLI-ONLY admin provisioning:  npm run admin:create   (locally: tsx; in the Docker image: node scripts/create-admin.mjs)
//
// This is the ONLY way to create an ADMIN user. There is deliberately no HTTP route, API endpoint or UI
// that can create or promote a user to ADMIN, and none must ever be added.
//
// Two ways to give it the details:
// - Environment: ADMIN_EMAIL, ADMIN_PASSWORD and optional ADMIN_NAME. Nothing is asked, so it works with
//   no terminal (a one-off ECS task, see docs/DEPLOYMENT.md).
// - Otherwise it asks at the terminal (or reads the answers from piped input).
// Safe to re-run: if the email already has an account, it becomes an ADMIN with the new password, and every
// session signed in before that is signed out. It never prints the password.

import { PrismaClient } from "@prisma/client";
import { createInterface } from "node:readline";
import {
  adminInputFromEnv,
  adminInputProblems,
  provisionAdmin,
  type AdminInput,
} from "../lib/admin-account";
import { MIN_PASSWORD_LENGTH } from "../lib/auth-routes";
import { hashPassword } from "../lib/password";

try {
  process.loadEnvFile(".env.local"); // tsx does not load env files itself; absent in the container
} catch {
  // fall through: DATABASE_URL may already be set in the environment
}

/** Asks at the terminal. One readline interface for the whole session, so piped lines are not dropped. */
async function askForInput(): Promise<AdminInput> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: process.stdin.isTTY,
  });
  const queued: string[] = [];
  const waiting: ((line: string) => void)[] = [];
  let closed = false;
  let muted = false;
  rl.on("line", (line) => (waiting.length ? waiting.shift()!(line) : queued.push(line)));
  rl.on("close", () => {
    closed = true;
    waiting.splice(0).forEach((w) => w(""));
  });
  // While muted, readline's echo of typed characters is suppressed (used for passwords).
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
    if (!muted) process.stdout.write(s);
  };

  const ask = (question: string, hidden = false) => {
    process.stdout.write(question);
    muted = hidden;
    return new Promise<string>((resolve) => {
      const done = (line: string) => {
        if (hidden && process.stdin.isTTY) process.stdout.write("\n");
        muted = false;
        resolve(line);
      };
      const next = queued.shift();
      if (next !== undefined) done(next);
      else if (closed) done("");
      else waiting.push(done);
    });
  };

  try {
    const email = (await ask("Admin email: ")).trim().toLowerCase();
    if (!email && closed) {
      throw new Error(
        "No input. With no terminal, set ADMIN_EMAIL and ADMIN_PASSWORD (and optionally ADMIN_NAME).",
      );
    }
    const name = (await ask("Display name (optional): ")).trim() || null;
    const password = await ask(`Password (min ${MIN_PASSWORD_LENGTH} characters): `, true);
    const problems = adminInputProblems(email, password);
    if (problems.length) throw new Error(problems.join(" "));
    const confirm = await ask("Confirm password: ", true);
    if (confirm !== password) throw new Error("Passwords do not match.");
    return { email, name, password };
  } finally {
    rl.close();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Create .env.local first (see .env.example).");
    process.exit(1);
  }

  const fromEnv = adminInputFromEnv();
  if (fromEnv && "problems" in fromEnv) throw new Error(fromEnv.problems.join(" "));
  const input = fromEnv ? fromEnv.input : await askForInput();

  const prisma = new PrismaClient();
  try {
    const r = await provisionAdmin(prisma, input, await hashPassword(input.password));
    if (r.action === "created") {
      console.log(`Created ADMIN user ${r.email} (id ${r.id}).`);
    } else {
      console.log(
        `${r.email} already had an account (id ${r.id}): ${r.wasAdmin ? "it is an ADMIN" : "it is now an ADMIN"}, ` +
          "the password was changed, and every session signed in before now is signed out.",
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
