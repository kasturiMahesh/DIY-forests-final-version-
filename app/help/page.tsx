import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { HelpCentre } from "@/components/support/HelpCentre";

export const metadata: Metadata = {
  title: "Help centre — DIY Forests",
  description:
    "Answers about the free DIY Forests videos, booking the monthly webinar, your account, and cancellations and refunds.",
};

export default function HelpPage() {
  return (
    <SiteShell>
      <main id="top" className="cp">
        <div className="wrap cp-narrow">
          <Link href="/" className="am-back">
            ← Back to home
          </Link>
          <h1>Help centre</h1>
          <p className="cp-lede">
            Quick answers about the videos, the monthly webinar and your account.
          </p>
          <HelpCentre />
        </div>
      </main>
    </SiteShell>
  );
}
