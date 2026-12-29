import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { ContactForm } from "@/components/support/ContactForm";
import { auth } from "@/lib/auth";
import {
  HELP_PATH,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL,
} from "@/lib/support-info";

export const metadata: Metadata = {
  title: "Contact us — DIY Forests",
  description:
    "Get in touch with DIY Forests about the webinar, payments and refunds, the videos or your account.",
};

export default async function ContactPage() {
  const session = await auth();
  return (
    <SiteShell session={session}>
      <main id="top" className="cp">
        <div className="wrap cp-narrow">
          <Link href="/" className="am-back">
            ← Back to home
          </Link>
          <h1>Contact us</h1>
          <p className="cp-lede">
            We&apos;re happy to help. Many questions are already answered in the{" "}
            <Link href={HELP_PATH}>Help centre</Link>.
          </p>

          <section className="cp-section" aria-labelledby="ct-direct">
            <h2 id="ct-direct">Email or call</h2>
            <dl className="cp-contact">
              <div>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
                </dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>
                  <a href={`tel:${SUPPORT_PHONE_TEL}`}>{SUPPORT_PHONE_DISPLAY}</a>
                </dd>
              </div>
            </dl>
          </section>

          <section className="cp-section" aria-labelledby="ct-form">
            <h2 id="ct-form">Send us a message</h2>
            <p>Tell us what you need and we&apos;ll reply by email.</p>
            <ContactForm name={session?.user?.name ?? ""} email={session?.user?.email ?? ""} />
          </section>
        </div>
      </main>
    </SiteShell>
  );
}
