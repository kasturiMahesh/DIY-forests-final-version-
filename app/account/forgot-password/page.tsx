import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/account/ForgotPasswordForm";
import { SiteShell } from "@/components/SiteShell";
import { safeRedirect } from "@/lib/auth-routes";

export const metadata: Metadata = {
  title: "Forgot password — DIY Forests",
  robots: { index: false },
};

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const sp = await searchParams;
  const redirectTo = safeRedirect(Array.isArray(sp.redirect) ? sp.redirect[0] : sp.redirect);
  return (
    <SiteShell>
      <main id="top" className="auth">
        <div className="wrap">
          <div className="auth-card">
            <span className="section-tag">Account</span>
            <h1>Forgot password</h1>
            <p className="auth-lede">
              Enter the email address you signed up with. We&apos;ll email you a link to set a new
              password.
            </p>
            <ForgotPasswordForm redirectTo={redirectTo} />
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
