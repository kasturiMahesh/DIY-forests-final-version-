// npm run admin:list / admin:remove (lib/admin-manage.ts and the scripts themselves).
import { cleanup, makeUser, prisma, resetDb, uniq } from "./helpers";
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { adminEmailFromEnv, formatAdminList, listAdmins, removeAdmin } from "../lib/admin-manage";
import { isSessionStillValid } from "../lib/session-check";

beforeEach(resetDb);
after(cleanup);

async function makeAdmin(name: string | null = "Admin") {
  const u = await makeUser(`${uniq("admin")}@example.com`);
  return prisma.user.update({ where: { id: u.id }, data: { role: "ADMIN", name } });
}

/** Runs a script the way `npm run` does locally (tsx), against the TEST database, with no terminal attached. */
function runScript(script: string, env: Record<string, string> = {}) {
  const root = path.resolve(__dirname, "..");
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [path.join(root, "node_modules/tsx/dist/cli.mjs"), path.join(root, "scripts", script)],
      { cwd: root, env: { ...process.env, ...env }, timeout: 60_000 },
      (err, stdout, stderr) =>
        resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout, stderr }),
    );
  });
}

describe("admin:list", () => {
  it("lists only admins, oldest first, with name, created and last sign-in", async () => {
    const first = await makeAdmin("First Admin");
    await makeUser(); // a customer: not listed
    const second = await makeAdmin(null);
    const signedIn = new Date("2026-12-30T10:15:00Z");
    await prisma.user.update({ where: { id: second.id }, data: { lastSignInAt: signedIn } });

    const list = await listAdmins(prisma);
    assert.deepEqual(
      list.map((a) => a.email),
      [first.email, second.email],
    );
    const lines = formatAdminList(list);
    assert.match(lines[0], /^EMAIL\s+NAME\s+CREATED\s+LAST SIGN-IN\s+2FA$/);
    assert.match(
      lines[1],
      new RegExp(`^${first.email}\\s+First Admin\\s+\\d{4}-.*UTC\\s+never\\s+off$`),
    );
    assert.match(lines[2], /\s+-\s+.*2026-12-30 10:15 UTC\s+off$/);
    assert.equal(lines[3], "2 admin account(s).");
    assert.deepEqual(formatAdminList([]), ["No admin accounts."]);
  });

  it("the script runs with no terminal and prints no password hash", async () => {
    const a = await makeAdmin("Script Admin");
    const r = await runScript("admin-list.ts");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, new RegExp(a.email.replace(/[.]/g, "\\.")));
    assert.ok(!r.stdout.includes(a.passwordHash));
    assert.ok(!/\$argon2|\$2[aby]\$|scrypt/i.test(r.stdout));
  });
});

describe("admin:remove", () => {
  it("reads ADMIN_EMAIL (lower-cased) and refuses a missing or invalid one", () => {
    assert.deepEqual(adminEmailFromEnv({ ADMIN_EMAIL: " Owner@Example.COM " }), {
      email: "owner@example.com",
    });
    assert.ok("problem" in adminEmailFromEnv({}));
    assert.ok("problem" in adminEmailFromEnv({ ADMIN_EMAIL: "nope" }));
  });

  it("turns the admin into a customer and signs out every session it had", async () => {
    const keep = await makeAdmin();
    const gone = await makeAdmin();
    const signedInAt = Date.now() - 60_000;
    assert.equal(await isSessionStillValid(gone.id, signedInAt), true);

    const r = await removeAdmin(prisma, gone.email);
    assert.deepEqual(r, { action: "removed", email: gone.email, remaining: 1 });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: gone.id } });
    assert.equal(row.role, "CUSTOMER");
    assert.ok(row.passwordChangedAt);
    assert.equal(await isSessionStillValid(gone.id, signedInAt), false, "old session signed out");
    assert.equal(row.passwordHash, gone.passwordHash, "the password itself is unchanged");
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: keep.id } })).role, "ADMIN");
  });

  it("refuses to remove the last admin, a customer, or an unknown email", async () => {
    const only = await makeAdmin();
    const customer = await makeUser();
    const last = await removeAdmin(prisma, only.email);
    assert.equal(last.action === "refused" && last.reason, "last-admin");
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: only.id } })).role, "ADMIN");
    const notAdmin = await removeAdmin(prisma, customer.email);
    assert.equal(notAdmin.action === "refused" && notAdmin.reason, "not-admin");
    const unknown = await removeAdmin(prisma, "nobody@example.com");
    assert.equal(unknown.action === "refused" && unknown.reason, "no-account");
  });

  it("two removals at once can never remove both of the last two admins", async () => {
    const a = await makeAdmin();
    const b = await makeAdmin();
    const results = await Promise.all([removeAdmin(prisma, a.email), removeAdmin(prisma, b.email)]);
    assert.deepEqual(results.map((r) => r.action).sort(), ["refused", "removed"]);
    assert.equal(await prisma.user.count({ where: { role: "ADMIN" } }), 1);
  });

  it("the script: exit 0 when removed, 1 (nothing changed) for the last admin", async () => {
    const a = await makeAdmin();
    const b = await makeAdmin();
    const ok = await runScript("admin-remove.ts", { ADMIN_EMAIL: a.email.toUpperCase() });
    assert.equal(ok.code, 0, ok.stderr);
    assert.match(ok.stdout, /is no longer an admin .* 1 admin\(s\) left\./);
    const refused = await runScript("admin-remove.ts", { ADMIN_EMAIL: b.email });
    assert.equal(refused.code, 1);
    assert.match(refused.stderr, /only admin/);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: b.id } })).role, "ADMIN");
    const missing = await runScript("admin-remove.ts", { ADMIN_EMAIL: "" });
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /Set ADMIN_EMAIL/);
  });
});
