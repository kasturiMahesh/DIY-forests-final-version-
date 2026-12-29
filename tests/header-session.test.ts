// The header's account menu must not depend on a slow /api/auth/session call on pages that already know who is
// signed in. Renders the real SiteShell/Header to HTML (as the server does) and checks what the first HTML shows.
import "./react-global";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import type { Session } from "next-auth";
import { SiteShell } from "../components/SiteShell";

const signedIn: Session = {
  user: { id: "u_1", name: "Demo Customer", email: "customer@example.test", role: "CUSTOMER" },
  expires: new Date(Date.now() + 3_600_000).toISOString(),
} as Session;

// Children go in as createElement's third argument; the cast only says they are supplied there.
const render = (session?: Session | null) =>
  renderToString(
    createElement(
      SiteShell,
      { session } as ComponentProps<typeof SiteShell>,
      createElement("main", null, "page"),
    ),
  );

describe("header account menu", () => {
  test("signed in, session from the server: the account menu is in the first HTML (no loading gap)", () => {
    const html = render(signedIn);
    assert.match(html, /aria-label="Account menu for Demo Customer"/);
    assert.match(html, /Signed in as (<!-- -->)?Demo Customer/); // the mobile menu's links too
    assert.doesNotMatch(html, /acct-placeholder/);
    assert.doesNotMatch(html, />Sign in</);
  });

  test("signed out, known on the server: 'Sign in' straight away", () => {
    const html = render(null);
    assert.match(html, />Sign in</);
    assert.doesNotMatch(html, /Account menu for/);
    assert.doesNotMatch(html, /acct-placeholder/);
  });

  test("static pages (session unknown): a placeholder until the browser has asked /api/auth/session", () => {
    const html = render(undefined);
    assert.match(html, /acct-placeholder/);
  });

  test("every page that calls auth() hands the result to SiteShell", () => {
    const root = path.resolve(__dirname, "..");
    for (const [page, prop] of [
      ["app/account/bookings/page.tsx", "session={session}"],
      ["app/account/change-password/page.tsx", "session={session}"],
      ["app/contact/page.tsx", "session={session}"],
      ["app/account/sign-in/page.tsx", "session={null}"],
      ["app/account/sign-up/page.tsx", "session={null}"],
    ]) {
      const src = readFileSync(path.join(root, page), "utf8");
      assert.ok(src.includes("auth()"), `${page} calls auth()`);
      assert.ok(src.includes(`<SiteShell ${prop}>`), `${page} passes ${prop} to SiteShell`);
    }
  });
});
