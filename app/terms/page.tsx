import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { BOOKINGS_PATH, MIN_PASSWORD_LENGTH } from "@/lib/auth-routes";
import { HOLD_MINUTES } from "@/lib/booking-constants";
import { GST_RATE_PERCENT } from "@/lib/pricing";
import {
  CONTACT_PATH,
  OPERATOR_NAME,
  OPERATOR_PLACE,
  PRIVACY_PATH,
  REFUND_POLICY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL,
} from "@/lib/support-info";

export const metadata: Metadata = {
  title: "Terms & Conditions — DIY Forests",
  description:
    "The terms for using DIY Forests: accounts, the free course videos, monthly webinar bookings, payments, cancellations and refunds.",
};

const LAST_UPDATED = "1 January 2027";

// TODO(Afforestt): Draft: to be approved by Afforestt.
// Written from how the site works today. Numbers come from the code (lib/pricing.ts, lib/booking-constants.ts,
// lib/auth-routes.ts); refund rules are only linked, never restated, so /refund-policy (lib/refund-policy.ts) stays
// the single source.
export default function TermsPage() {
  return (
    <SiteShell>
      <main id="top" className="cp">
        <div className="wrap cp-narrow">
          <Link href="/" className="am-back">
            ← Back to home
          </Link>
          <h1>Terms &amp; Conditions</h1>
          <p className="cp-lede">
            The rules for using DIY Forests, watching the course videos and booking the monthly
            webinar. By using the site you agree to them.
          </p>

          <section className="cp-section" aria-labelledby="tc-who">
            <h2 id="tc-who">Who we are</h2>
            <p>
              DIY Forests is the training platform of {OPERATOR_NAME}, {OPERATOR_PLACE}.
              &ldquo;We&rdquo; and &ldquo;us&rdquo; on this page mean {OPERATOR_NAME}. You can reach
              us at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or{" "}
              <a href={`tel:${SUPPORT_PHONE_TEL}`}>{SUPPORT_PHONE_DISPLAY}</a>.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-account">
            <h2 id="tc-account">Your account</h2>
            <p>
              You need an account to book the webinar, but not to watch the videos. Give your real
              name and an email address you use, because that is where we send your booking emails.
              Choose a password of at least {MIN_PASSWORD_LENGTH} characters and keep it to
              yourself: you are responsible for what is done with your account. If you think someone
              else has used it, reset your password and tell us.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-videos">
            <h2 id="tc-videos">The course videos</h2>
            <p>
              The Forest Creation Tutorials are free to watch. Before the first video, we ask for
              your email address; after that they stay unlocked in that browser. The videos are for
              your own learning. Please don&apos;t download, re-upload or sell them.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-booking">
            <h2 id="tc-booking">Booking the monthly webinar</h2>
            <ul className="cp-list">
              <li>
                <strong>Price:</strong> if your phone number has the India country code (+91), you
                pay in Indian rupees, plus {GST_RATE_PERCENT}% GST. Otherwise you pay a flat price
                in US dollars, with no GST. The exact amount is shown before you pay.
              </li>
              <li>
                <strong>Holding your seat:</strong> when you start a booking, we hold a seat for{" "}
                {HOLD_MINUTES} minutes while you pay. If you don&apos;t finish paying in that time,
                the seat is released.
              </li>
              <li>
                <strong>Confirmation:</strong> your booking is confirmed only once your payment has
                been received. It then shows as Confirmed in{" "}
                <Link href={BOOKINGS_PATH}>My bookings</Link>, and we email you a confirmation. We
                email the joining link before the session.
              </li>
              <li>
                <strong>One seat per account</strong> for each webinar. The joining link is for you
                only; please don&apos;t share it.
              </li>
            </ul>
          </section>

          <section className="cp-section" aria-labelledby="tc-payment">
            <h2 id="tc-payment">Payment</h2>
            <p>
              Payments are handled by Razorpay. You enter your card or other payment details on
              Razorpay&apos;s payment form; they go to Razorpay, and we never see or store your card
              details. Razorpay&apos;s own terms also apply to the payment.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-refunds">
            <h2 id="tc-refunds">Cancellations and refunds</h2>
            <p>
              You can cancel your booking yourself in <Link href={BOOKINGS_PATH}>My bookings</Link>.
              How much is refunded, how the days are counted, what happens if we cancel or
              reschedule a webinar, and when the money arrives are all set out in our{" "}
              <Link href={REFUND_POLICY_PATH}>Refund policy</Link>, which is part of these terms.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-content">
            <h2 id="tc-content">Our content</h2>
            <p>
              The videos, webinar material, text and images on this site belong to {OPERATOR_NAME}{" "}
              or are used with permission. You may use what you learn to grow your own forests. You
              may not copy, record or republish the material, or use it to run paid courses, without
              our written permission.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-use">
            <h2 id="tc-use">Using the site fairly</h2>
            <p>
              Please don&apos;t misuse the site: no attempts to break into accounts or the site
              itself, no automated scraping or mass sign-ups, no false bookings, and nothing
              unlawful or abusive in messages to us. We may stop providing the site to anyone who
              breaks these rules.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-results">
            <h2 id="tc-results">What we can and can&apos;t promise</h2>
            <p>
              We teach the method as well as we can, but how a forest grows depends on your site,
              soil, climate, plants and care, which we don&apos;t control. We can&apos;t guarantee
              any particular result. As far as the law allows, our total responsibility to you for a
              booking is limited to the amount you paid for it. Nothing in these terms takes away
              rights you have under Indian consumer law.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-privacy">
            <h2 id="tc-privacy">Your personal data</h2>
            <p>
              How we collect and use your data is explained in our{" "}
              <Link href={PRIVACY_PATH}>Privacy Policy</Link>.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-changes">
            <h2 id="tc-changes">Changes to these terms</h2>
            <p>
              We may update these terms. The date below shows the latest version. A booking you have
              already paid for stays under the terms that applied when you booked.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="tc-law">
            <h2 id="tc-law">Law and disputes</h2>
            <p>
              These terms are governed by the laws of India. Any dispute goes to the courts of
              Uttarakhand, India. Please <Link href={CONTACT_PATH}>contact us</Link> first: most
              problems can be sorted out quickly.
            </p>
          </section>

          <p className="cp-updated">Last updated: {LAST_UPDATED}</p>
        </div>
      </main>
    </SiteShell>
  );
}
