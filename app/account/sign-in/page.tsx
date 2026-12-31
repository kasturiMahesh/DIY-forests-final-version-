import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/account/SignInForm";
import { SiteShell } from "@/components/SiteShell";
import { adminTwoStepEnabled } from "@/lib/admin-two-step";
import { auth } from "@/lib/auth";
import { safeRedirect } from "@/lib/auth-routes";

export const metadata: Metadata = {
  title: "Sign in — DIY Forests",
  robots: { index: false },
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const sp = await searchParams;
  const redirectTo = safeRedirect(Array.isArray(sp.redirect) ? sp.redirect[0] : sp.redirect);
  if (await auth()) redirect(redirectTo);
  const forBooking = redirectTo.includes("reserve=webinar");

  return (
    <SiteShell session={null}>
      <main id="top" className="auth">
        <div className="wrap">
          <div className="auth-card">
            <span className="section-tag">Account</span>
            <h1>Sign in</h1>
            <p className="auth-lede">
              {forBooking
                ? "Sign in to reserve your seat at the monthly webinar."
                : "Welcome back. Sign in to see your bookings."}
            </p>
            <SignInForm redirectTo={redirectTo} adminTwoStep={adminTwoStepEnabled()} />
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
