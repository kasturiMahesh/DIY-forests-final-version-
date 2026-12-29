import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ChangePasswordForm } from "@/components/account/ChangePasswordForm";
import { SiteShell } from "@/components/SiteShell";
import { lookupAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  ADMIN_PATH,
  BOOKINGS_PATH,
  CHANGE_PASSWORD_PATH,
  signInUrl,
  twoFactorUrl,
} from "@/lib/auth-routes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Change password — DIY Forests",
  robots: { index: false, follow: false },
};

export default async function ChangePasswordPage() {
  const session = await auth();
  if (!session?.user?.email) redirect(signInUrl(CHANGE_PASSWORD_PATH));
  // An admin finishes two-step sign-in first: the password alone must not be enough to change the password.
  if ((await lookupAdmin()).state === "second-step") redirect(twoFactorUrl(CHANGE_PASSWORD_PATH));
  // Display only (which link to offer afterwards): /admin checks the role itself.
  const back =
    session.user.role === "ADMIN"
      ? { href: ADMIN_PATH, label: "Back to the admin portal" }
      : { href: BOOKINGS_PATH, label: "Go to my bookings" };
  return (
    <SiteShell session={session}>
      <main id="top" className="auth">
        <div className="wrap">
          <div className="auth-card">
            <span className="section-tag">Account</span>
            <h1>Change password</h1>
            <p className="auth-lede">
              Enter your current password, then choose a new one. Other devices will be signed out.
            </p>
            <ChangePasswordForm email={session.user.email} back={back} />
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
