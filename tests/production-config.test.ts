import "./env";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertProductionEnv,
  isLocalProductionCheck,
  paymentModeLabel,
  productionEnvProblems,
  productionEnvWarnings,
  razorpayKeyProblems,
} from "../lib/env-check";
import { adminTwoStepEnabled } from "../lib/admin-two-step";
import { ipFromForwardedFor, trustedProxyHops } from "../lib/request-ip";

/** A complete, valid production environment. Tests change one thing at a time. */
const good = (): NodeJS.ProcessEnv => ({
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://u:p@db.internal:5432/app",
  NEXTAUTH_SECRET: "x".repeat(44),
  NEXTAUTH_URL: "https://diyforests.example",
  AUTH_TRUST_HOST: "true",
  PAYMENT_GATEWAY_MODE: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_abc123",
  RAZORPAY_KEY_SECRET: "secret",
  RAZORPAY_WEBHOOK_SECRET: "whsec",
  EMAIL_TRANSPORT: "ses",
  EMAIL_FROM: "DIY Forests <bookings@diyforests.example>",
  ADMIN_TWO_STEP: "on",
  ADMIN_TOTP_KEY: "0f".repeat(32),
});

describe("production startup guard", () => {
  it("accepts a complete configuration", () => {
    assert.deepEqual(productionEnvProblems(good()), []);
  });

  it("accepts an IAM user's key pair (Lightsail)", () => {
    const env = { ...good(), AWS_ACCESS_KEY_ID: "AKIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "s3cr3t" };
    assert.deepEqual(productionEnvProblems(env), []);
  });

  it("does nothing outside production", () => {
    assert.deepEqual(productionEnvProblems({ NODE_ENV: "development" }), []);
  });

  for (const [what, change, pattern] of [
    ["no database", { DATABASE_URL: undefined }, /DATABASE_URL/],
    ["short secret", { NEXTAUTH_SECRET: "short" }, /NEXTAUTH_SECRET/],
    ["http URL", { NEXTAUTH_URL: "http://diyforests.example" }, /https/],
    ["no AUTH_TRUST_HOST", { AUTH_TRUST_HOST: undefined }, /AUTH_TRUST_HOST/],
    ["simulated payments", { PAYMENT_GATEWAY_MODE: "simulated" }, /PAYMENT_GATEWAY_MODE/],
    ["bad proxy hops", { TRUSTED_PROXY_HOPS: "two" }, /TRUSTED_PROXY_HOPS/],
    ["file email", { EMAIL_TRANSPORT: "file" }, /EMAIL_TRANSPORT/],
    ["no email transport", { EMAIL_TRANSPORT: undefined }, /EMAIL_TRANSPORT/],
    ["no sender", { EMAIL_FROM: undefined }, /EMAIL_FROM/],
    ["no webhook secret", { RAZORPAY_WEBHOOK_SECRET: undefined }, /RAZORPAY_WEBHOOK_SECRET/],
    ["no key secret", { RAZORPAY_KEY_SECRET: undefined }, /RAZORPAY_KEY_SECRET/],
    ["no TOTP key", { ADMIN_TOTP_KEY: undefined }, /ADMIN_TOTP_KEY must be set/],
    ["short TOTP key", { ADMIN_TOTP_KEY: "abc123" }, /ADMIN_TOTP_KEY must be 32 bytes/],
    ["AWS key id without secret", { AWS_ACCESS_KEY_ID: "AKIAEXAMPLE" }, /set together/],
    ["AWS secret without key id", { AWS_SECRET_ACCESS_KEY: "s3cr3t" }, /set together/],
  ] as const) {
    it(`refuses: ${what}`, () => {
      const problems = productionEnvProblems({ ...good(), ...change });
      assert.ok(
        problems.some((p) => pattern.test(p)),
        problems.join(" | "),
      );
    });
  }

  it("LOCAL_PRODUCTION_CHECK allows simulated payments only on a localhost URL", () => {
    const local = {
      ...good(),
      LOCAL_PRODUCTION_CHECK: "true",
      NEXTAUTH_URL: "http://localhost:3000",
      PAYMENT_GATEWAY_MODE: "simulated",
      EMAIL_TRANSPORT: "file",
    };
    assert.equal(isLocalProductionCheck(local), true);
    assert.deepEqual(productionEnvProblems(local), []);

    const remote = { ...local, NEXTAUTH_URL: "https://diyforests.example" };
    assert.equal(isLocalProductionCheck(remote), false);
    const problems = productionEnvProblems(remote);
    assert.ok(problems.some((p) => /LOCAL_PRODUCTION_CHECK/.test(p)));
    assert.ok(problems.some((p) => /PAYMENT_GATEWAY_MODE/.test(p)));
    assert.ok(problems.some((p) => /EMAIL_TRANSPORT/.test(p)));
  });

  it("never puts a secret's value in a message", () => {
    const problems = productionEnvProblems({ ...good(), NEXTAUTH_SECRET: "tooShortSecretValue" });
    assert.ok(!problems.join(" ").includes("tooShortSecretValue"));
  });
});

describe("Razorpay live switch (any environment)", () => {
  const rz = (key: string, allowLive?: string): NodeJS.ProcessEnv => ({
    NODE_ENV: "development",
    PAYMENT_GATEWAY_MODE: "razorpay",
    RAZORPAY_KEY_ID: key,
    ...(allowLive === undefined ? {} : { RAZORPAY_ALLOW_LIVE: allowLive }),
  });

  it("test key without the switch: fine (razorpay test)", () => {
    assert.deepEqual(razorpayKeyProblems(rz("rzp_test_abc")), []);
    assert.equal(paymentModeLabel(rz("rzp_test_abc")), "razorpay test");
  });

  it("live key with the switch: fine (razorpay live)", () => {
    assert.deepEqual(razorpayKeyProblems(rz("rzp_live_abc", "true")), []);
    assert.equal(paymentModeLabel(rz("rzp_live_abc", "true")), "razorpay live");
  });

  it("live key WITHOUT the switch refuses to start, even in development", () => {
    assert.match(razorpayKeyProblems(rz("rzp_live_abc"))[0], /LIVE key/);
    assert.throws(() => assertProductionEnv(rz("rzp_live_abc", "false")), /RAZORPAY_ALLOW_LIVE/);
  });

  it("switch on with a TEST key refuses to start", () => {
    assert.match(razorpayKeyProblems(rz("rzp_test_abc", "true"))[0], /not a live key/);
  });

  it("a malformed switch value is refused; simulated mode ignores the keys", () => {
    assert.match(razorpayKeyProblems(rz("rzp_test_abc", "yes"))[0], /"true" or "false"/);
    assert.deepEqual(
      razorpayKeyProblems({ NODE_ENV: "development", RAZORPAY_KEY_ID: "rzp_live_abc" }),
      [],
    );
    assert.equal(paymentModeLabel({ NODE_ENV: "development" }), "simulated");
  });

  it("messages never contain the key", () => {
    const all = [
      ...razorpayKeyProblems(rz("rzp_live_SECRETISH")),
      ...razorpayKeyProblems(rz("rzp_test_SECRETISH", "true")),
    ].join(" ");
    assert.ok(!all.includes("SECRETISH"));
  });
});

describe("client IP from X-Forwarded-For", () => {
  it("behind one proxy (the ALB) takes the entry the ALB appended, not a forged first entry", () => {
    assert.equal(ipFromForwardedFor("6.6.6.6, 203.0.113.9", 1), "203.0.113.9");
    assert.equal(ipFromForwardedFor("203.0.113.9", 1), "203.0.113.9");
  });

  it("behind Caddy (Lightsail): Caddy replaces the header with the one address it saw, IPv4 or IPv6", () => {
    // What deploy/lightsail/Caddyfile sends, whatever the visitor put in X-Forwarded-For (checked against a real
    // Caddy 2.11): a single bare address.
    assert.equal(ipFromForwardedFor("203.0.113.9", 1), "203.0.113.9");
    assert.equal(ipFromForwardedFor("2001:db8::7", 1), "2001:db8::7");
    // If Caddy were ever configured to trust and append, the last entry would still be the visitor.
    assert.equal(ipFromForwardedFor("6.6.6.6, 2001:db8::7", 1), "2001:db8::7");
  });

  it("with two trusted proxies takes the second entry from the end", () => {
    assert.equal(ipFromForwardedFor("6.6.6.6, 203.0.113.9, 10.0.0.5", 2), "203.0.113.9");
  });

  it("ignores the header with 0 hops, a missing header, too few entries or a non-IP", () => {
    assert.equal(ipFromForwardedFor("203.0.113.9", 0), null);
    assert.equal(ipFromForwardedFor(null, 1), null);
    assert.equal(ipFromForwardedFor("203.0.113.9", 2), null);
    assert.equal(ipFromForwardedFor("not-an-ip", 1), null);
  });

  it("TRUSTED_PROXY_HOPS defaults to 1", () => {
    assert.equal(trustedProxyHops({}), 1);
    assert.equal(trustedProxyHops({ TRUSTED_PROXY_HOPS: "0" }), 0);
    assert.equal(trustedProxyHops({ TRUSTED_PROXY_HOPS: "9" }), 1);
  });
});

describe("ADMIN_TWO_STEP (admin two-step sign-in switch)", () => {
  const WARNING = "Admin two-step sign-in is OFF (ADMIN_TWO_STEP).";
  const off = (): NodeJS.ProcessEnv => ({
    ...good(),
    ADMIN_TWO_STEP: "off",
    ADMIN_TOTP_KEY: undefined,
  });

  it("is off unless it is exactly on (any letter case)", () => {
    assert.equal(adminTwoStepEnabled({}), false);
    assert.equal(adminTwoStepEnabled({ ADMIN_TWO_STEP: "off" }), false);
    assert.equal(adminTwoStepEnabled({ ADMIN_TWO_STEP: "on" }), true);
    assert.equal(adminTwoStepEnabled({ ADMIN_TWO_STEP: " ON " }), true);
    assert.equal(adminTwoStepEnabled({ ADMIN_TWO_STEP: "true" }), false);
  });

  it("off (or unset): starts without ADMIN_TOTP_KEY, with one warning line", () => {
    assert.deepEqual(productionEnvProblems(off()), []);
    assert.doesNotThrow(() => assertProductionEnv(off()));
    const unset = { ...off(), ADMIN_TWO_STEP: undefined };
    assert.deepEqual(productionEnvProblems(unset), []);
    assert.deepEqual(productionEnvWarnings(off()), [WARNING]);
    assert.deepEqual(productionEnvWarnings(unset), [WARNING]);
  });

  it("on: refuses to start without a valid ADMIN_TOTP_KEY, and no warning", () => {
    const on = { ...off(), ADMIN_TWO_STEP: "on" };
    assert.ok(productionEnvProblems(on).some((p) => /ADMIN_TOTP_KEY must be set/.test(p)));
    assert.throws(() => assertProductionEnv(on), /ADMIN_TOTP_KEY must be set/);
    assert.deepEqual(productionEnvProblems({ ...on, ADMIN_TOTP_KEY: "0f".repeat(32) }), []);
    assert.deepEqual(productionEnvWarnings({ ...on, ADMIN_TOTP_KEY: "0f".repeat(32) }), []);
  });

  it("refuses any other value instead of quietly treating it as off", () => {
    const problems = productionEnvProblems({ ...off(), ADMIN_TWO_STEP: "yes" });
    assert.ok(
      problems.some((p) => /ADMIN_TWO_STEP must be "on" or "off"/.test(p)),
      problems.join(" | "),
    );
  });

  it("no warning outside production", () => {
    assert.deepEqual(productionEnvWarnings({ NODE_ENV: "development" }), []);
  });
});
