import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/account/SignUpForm";
import { SiteShell } from "@/components/SiteShell";
import { auth } from "@/lib/auth";
import { safeRedirect } from "@/lib/auth-routes";

export const metadata: Metadata = {
  title: "Create account — DIY Forests",
  robots: { index: false },
};

export default async function SignUpPage({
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
            <h1>Create your account</h1>
            <p className="auth-lede">
              {forBooking
                ? "You need an account to reserve a seat at the monthly webinar. It takes a minute."
                : "Create an account to book webinar seats and see your bookings."}
            </p>
            <SignUpForm redirectTo={redirectTo} />
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
