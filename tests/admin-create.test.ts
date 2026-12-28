import "./env";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adminInputFromEnv, adminInputProblems } from "../lib/admin-account";
import { MIN_PASSWORD_LENGTH } from "../lib/auth-routes";

const strong = "correct-horse-battery";

describe("admin:create input", () => {
  it("asks at the terminal when neither ADMIN_EMAIL nor ADMIN_PASSWORD is set", () => {
    assert.equal(adminInputFromEnv({ ADMIN_NAME: "Only a name" }), null);
  });

  it("reads email (lower-cased), name and password from the environment", () => {
    assert.deepEqual(
      adminInputFromEnv({
        ADMIN_EMAIL: " Owner@Example.COM ",
        ADMIN_NAME: " Owner ",
        ADMIN_PASSWORD: strong,
      }),
      { input: { email: "owner@example.com", name: "Owner", password: strong } },
    );
    assert.deepEqual(adminInputFromEnv({ ADMIN_EMAIL: "o@example.com", ADMIN_PASSWORD: strong }), {
      input: { email: "o@example.com", name: null, password: strong },
    });
  });

  it("needs both ADMIN_EMAIL and ADMIN_PASSWORD once either is set", () => {
    assert.ok("problems" in adminInputFromEnv({ ADMIN_EMAIL: "o@example.com" })!);
    assert.ok("problems" in adminInputFromEnv({ ADMIN_PASSWORD: strong })!);
  });

  it("refuses passwords shorter than the sign-up minimum, without repeating them", () => {
    const short = "x".repeat(MIN_PASSWORD_LENGTH - 1);
    const result = adminInputFromEnv({ ADMIN_EMAIL: "o@example.com", ADMIN_PASSWORD: short });
    assert.ok(result && "problems" in result);
    assert.match(result.problems.join(" "), new RegExp(`at least ${MIN_PASSWORD_LENGTH}`));
    assert.ok(!result.problems.join(" ").includes(short));
    assert.deepEqual(adminInputProblems("o@example.com", "x".repeat(MIN_PASSWORD_LENGTH)), []);
  });

  it("refuses an invalid email", () => {
    assert.equal(adminInputProblems("not-an-email", strong).length, 1);
  });
});
