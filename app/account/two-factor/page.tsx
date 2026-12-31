import type { Metadata } from "next";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { TwoFactorForm } from "@/components/account/TwoFactorForm";
import { SiteShell } from "@/components/SiteShell";
import { lookupAdmin } from "@/lib/admin";
import { pendingSetup } from "@/lib/admin-two-factor";
import { adminTwoStepEnabled } from "@/lib/admin-two-step";
import { auth, signOut } from "@/lib/auth";
import { ADMIN_PATH, safeRedirect, signInUrl, twoFactorUrl } from "@/lib/auth-routes";
import { groupSecret } from "@/lib/totp";

// Per request, never cached (next.config.ts also sends no-store and no Referer for this page: the setup view
// shows the authenticator secret).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Two-step sign-in — DIY Forests",
  robots: { index: false, follow: false },
};

async function signOutAndRestart() {
  "use server";
  await signOut({ redirectTo: signInUrl(ADMIN_PATH) });
}

/**
 * Admins only. First time: set up an authenticator app. Afterwards: the code prompt after every password sign-in.
 * While ADMIN_TWO_STEP is off there is nothing to do here: straight on to where the admin was going (the admin
 * portal by default), which checks the role itself.
 */
export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const sp = await searchParams;
  const redirectTo = safeRedirect(
    Array.isArray(sp.redirect) ? sp.redirect[0] : sp.redirect,
    ADMIN_PATH,
  );
  if (!adminTwoStepEnabled()) redirect(redirectTo);
  const who = await lookupAdmin();
  if (who.state === "anonymous") redirect(signInUrl(twoFactorUrl(redirectTo)));
  if (who.state === "not-admin") redirect("/");
  if (who.state === "admin") redirect(redirectTo);
  const session = await auth();

  let body: React.ReactNode;
  if (who.step === "invalid") {
    body = (
      <>
        <h1>Sign in again</h1>
        <p className="auth-lede">
          This sign-in can no longer be confirmed. Sign in again to continue.
        </p>
        <form action={signOutAndRestart}>
          <button className="btn btn-primary btn-block" type="submit">
            Sign in again
          </button>
        </form>
      </>
    );
  } else if (who.step === "setup") {
    const setup = await pendingSetup(who.admin.id);
    if (!setup) redirect(twoFactorUrl(redirectTo)); // set up meanwhile (another tab): ask for a code
    const svg = await QRCode.toString(setup.uri, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
    });
    body = (
      <>
        <h1>Set up two-step sign-in</h1>
        <p className="auth-lede">
          Admin accounts need a code from an authenticator app (Google Authenticator, Microsoft
          Authenticator, 1Password, Authy...) as well as the password.
        </p>
        <ol className="tfa-steps">
          <li>In the app, add an account and scan this QR code.</li>
          <li>
            Can&apos;t scan it? Enter this key instead (time-based):
            <code className="tfa-secret">{groupSecret(setup.secret)}</code>
          </li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL generated per request */}
        <img
          className="tfa-qr"
          src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
          width={200}
          height={200}
          alt="QR code for your authenticator app. If you can't scan it, enter the key shown above."
        />
        <TwoFactorForm mode="setup" redirectTo={redirectTo} />
      </>
    );
  } else {
    body = (
      <>
        <h1>Two-step sign-in</h1>
        <p className="auth-lede">
          Enter the 6-digit code from your authenticator app for <strong>{who.admin.email}</strong>.
        </p>
        <TwoFactorForm mode="code" redirectTo={redirectTo} />
      </>
    );
  }

  return (
    <SiteShell session={session}>
      <main id="top" className="auth">
        <div className="wrap">
          <div className="auth-card">
            <span className="section-tag">Admin</span>
            {body}
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
