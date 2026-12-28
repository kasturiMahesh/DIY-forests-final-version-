import type { Metadata } from "next";
import { ExpiredLink, ResetPasswordForm } from "@/components/account/ResetPasswordForm";
import { SiteShell } from "@/components/SiteShell";
import { safeRedirect } from "@/lib/auth-routes";
import { isResetTokenUsable } from "@/lib/password-reset";

// Per request, never cached (next.config.ts also sends no-store and Referrer-Policy: no-referrer for this path).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Choose a new password — DIY Forests",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[]; redirect?: string | string[] }>;
}) {
  const sp = await searchParams;
  const token = (Array.isArray(sp.token) ? sp.token[0] : sp.token) ?? "";
  const redirectTo = safeRedirect(Array.isArray(sp.redirect) ? sp.redirect[0] : sp.redirect);
  const usable = await isResetTokenUsable(token);

  return (
    <SiteShell>
      <main id="top" className="auth">
        <div className="wrap">
          <div className="auth-card">
            <span className="section-tag">Account</span>
            <h1>Choose a new password</h1>
            {usable ? (
              <>
                <p className="auth-lede">Pick a new password for your DIY Forests account.</p>
                <ResetPasswordForm token={token} redirectTo={redirectTo} />
              </>
            ) : (
              <ExpiredLink redirectTo={redirectTo} />
            )}
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
