import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { BOOKINGS_PATH } from "@/lib/auth-routes";
import { FULL_REFUND_DAYS, HALF_REFUND_DAYS, REFUND_BANK_DAYS } from "@/lib/refund-policy";
import {
  CONTACT_PATH,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL,
} from "@/lib/support-info";

export const metadata: Metadata = {
  title: "Refund policy — DIY Forests",
  description: `Cancel your DIY Forests webinar seat ${FULL_REFUND_DAYS} or more days ahead for a full refund, ${HALF_REFUND_DAYS} to ${FULL_REFUND_DAYS} days ahead for half. How to cancel and when refunds arrive.`,
};

const LAST_UPDATED = "28 December 2026";

// TODO(Afforestt): this policy wording must be reviewed and approved by Afforestt before launch.
// The numbers come from lib/refund-policy.ts, which the cancel flow also uses; change them there, not here.
export default function RefundPolicyPage() {
  return (
    <SiteShell>
      <main id="top" className="cp">
        <div className="wrap cp-narrow">
          <Link href="/" className="am-back">
            ← Back to home
          </Link>
          <h1>Refund policy</h1>
          <p className="cp-lede">
            You can cancel your monthly webinar seat yourself. How much you get back depends on how
            early you cancel.
          </p>

          <div className="cp-table-wrap">
            <table className="cp-table">
              <caption className="sr-only">Refund by time of cancellation</caption>
              <thead>
                <tr>
                  <th scope="col">When you cancel</th>
                  <th scope="col">Refund</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{FULL_REFUND_DAYS} or more days before the webinar starts</td>
                  <td>
                    <strong>Full refund</strong> (100% of the amount paid)
                  </td>
                </tr>
                <tr>
                  <td>
                    At least {HALF_REFUND_DAYS} days but less than {FULL_REFUND_DAYS} days before
                  </td>
                  <td>
                    <strong>Half refund</strong> (50% of the amount paid)
                  </td>
                </tr>
                <tr>
                  <td>Less than {HALF_REFUND_DAYS} days before, or after it starts</td>
                  <td>
                    <strong>No refund</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <section className="cp-section" aria-labelledby="rp-days">
            <h2 id="rp-days">How the days are counted</h2>
            <p>
              We count from the moment you cancel to the webinar&apos;s start time, in Indian
              Standard Time (IST). A day is a full 24 hours, so &ldquo;{FULL_REFUND_DAYS}{" "}
              days&rdquo; means {FULL_REFUND_DAYS} × 24 hours.
            </p>
            <p>
              For example, for a webinar that starts at 9:00 AM IST on the 20th, you get a full
              refund if you cancel by 9:00 AM IST on the 10th, and a half refund if you cancel by
              9:00 AM IST on the 15th.
            </p>
            <p>The amount paid includes GST, so a full refund includes the GST you paid.</p>
          </section>

          <section className="cp-section" aria-labelledby="rp-how">
            <h2 id="rp-how">How to cancel</h2>
            <p>
              Sign in and open <Link href={BOOKINGS_PATH}>My bookings</Link>. Choose{" "}
              <strong>Cancel booking</strong> next to the webinar. Before you confirm, we show you
              exactly how much will be refunded. We also email you when your booking is cancelled.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="rp-ours">
            <h2 id="rp-ours">If we cancel or reschedule</h2>
            <p>
              If Afforestt cancels or reschedules a webinar, every confirmed booking gets a full
              refund, whatever the date. We&apos;ll email you when this happens.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="rp-when">
            <h2 id="rp-when">When your refund arrives</h2>
            <p>
              Refunds go back to the payment method you used to pay. Once we&apos;ve sent the
              refund, banks usually take {REFUND_BANK_DAYS} to show it in your account.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="rp-unpaid">
            <h2 id="rp-unpaid">Unpaid or failed bookings</h2>
            <p>
              If your payment didn&apos;t go through, or you didn&apos;t finish paying, nothing was
              charged, so there is nothing to refund.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="rp-contact">
            <h2 id="rp-contact">Questions</h2>
            <p>
              Email us at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, call{" "}
              <a href={`tel:${SUPPORT_PHONE_TEL}`}>{SUPPORT_PHONE_DISPLAY}</a>, or use our{" "}
              <Link href={CONTACT_PATH}>contact form</Link>.
            </p>
          </section>

          <p className="cp-updated">Last updated: {LAST_UPDATED}</p>
        </div>
      </main>
    </SiteShell>
  );
}
