import type { Metadata } from "next";
import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { BOOKINGS_PATH } from "@/lib/auth-routes";
import {
  CONTACT_PATH,
  OPERATOR_NAME,
  OPERATOR_PLACE,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL,
  TERMS_PATH,
} from "@/lib/support-info";

export const metadata: Metadata = {
  title: "Privacy Policy — DIY Forests",
  description:
    "What personal data DIY Forests collects, why, where it is stored, who processes it, how long it is kept, and how to ask for a copy or deletion.",
};

const LAST_UPDATED = "1 January 2027";

// TODO(Afforestt): Draft: to be approved by Afforestt.
// Written from how the site works today. If a feature changes (what is collected, a new service provider, a new
// cookie or tracker), update this page in the same change. Sources: prisma/schema.prisma (what is stored),
// lib/geo.ts (coarse location), lib/video-lead.ts and lib/use-video-tracking.ts (browser storage), lib/auth.ts
// (session cookie), next.config.ts (the only outside services the browser may load).
export default function PrivacyPage() {
  return (
    <SiteShell>
      <main id="top" className="cp">
        <div className="wrap cp-narrow">
          <Link href="/" className="am-back">
            ← Back to home
          </Link>
          <h1>Privacy Policy</h1>
          <p className="cp-lede">
            What we collect when you use DIY Forests, why, where it is kept, and how to ask for a
            copy or have it deleted.
          </p>

          <section className="cp-section" aria-labelledby="pp-who">
            <h2 id="pp-who">Who we are</h2>
            <p>
              DIY Forests is run by {OPERATOR_NAME}, {OPERATOR_PLACE}. {OPERATOR_NAME} decides what
              personal data this site collects and how it is used. For anything about your data,
              email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or call{" "}
              <a href={`tel:${SUPPORT_PHONE_TEL}`}>{SUPPORT_PHONE_DISPLAY}</a>.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="pp-what">
            <h2 id="pp-what">What we collect</h2>
            <p>We only collect what you give us and what the site needs to work:</p>
            <ul className="cp-list">
              <li>
                <strong>Your account:</strong> your name, email address and password. We store the
                password only in a scrambled (hashed) form that cannot be turned back into the
                password. We also note when you last signed in.
              </li>
              <li>
                <strong>Webinar bookings:</strong> the session you booked, your phone number with
                its country code, the location you type in (for example your city), the price and
                currency, and the booking&apos;s status, including any cancellation and refund.
              </li>
              <li>
                <strong>Payments:</strong> Razorpay handles the payment. We receive and keep the
                Razorpay order and payment reference, the amount and the result, and the payment
                notifications Razorpay sends us. Your card number and CVV go to Razorpay only. We
                never see or store them.
              </li>
              <li>
                <strong>The course videos:</strong> the email address you enter before watching, the
                video language, and when you entered it. While you watch, we record which video,
                when playback started, how long it played and when it stopped, linked to a random
                identifier for your browser, not to your name or email.
              </li>
              <li>
                <strong>Country and region:</strong> when you unlock or watch the videos, we look up
                your country and region (for example &ldquo;India, Karnataka&rdquo;) from your IP
                address, using a database kept on our own server. We store only the country and
                region, not the IP address.
              </li>
              <li>
                <strong>Contact form:</strong> your name, email address, phone number (optional),
                the topic and your message.
              </li>
              <li>
                <strong>Password resets:</strong> when you ask for a reset link, we record when you
                asked and the IP address the request came from.
              </li>
              <li>
                <strong>Abuse protection:</strong> to stop automated abuse we count requests per IP
                address and per email address for a short time (at most a few hours).
              </li>
            </ul>
          </section>

          <section className="cp-section" aria-labelledby="pp-why">
            <h2 id="pp-why">Why we use it</h2>
            <ul className="cp-list">
              <li>
                To run your account and your bookings: confirming your seat, emailing you the
                confirmation and the joining link, and handling cancellations and refunds.
              </li>
              <li>
                To charge the right price: your phone&apos;s country code decides whether you pay in
                Indian rupees (with GST) or in US dollars.
              </li>
              <li>
                To send occasional updates about DIY Forests to the email address you enter before
                watching the videos. You can ask us to stop at any time.
              </li>
              <li>To answer your messages.</li>
              <li>
                To understand how the videos are used (views, watch time, countries), so we can
                improve the course.
              </li>
              <li>To keep the site secure and to meet tax and accounting rules.</li>
            </ul>
            <p>We do not sell your data, and we do not show advertising.</p>
          </section>

          <section className="cp-section" aria-labelledby="pp-where">
            <h2 id="pp-where">Where it is stored and who processes it</h2>
            <p>
              Your data is stored in India, on Amazon Web Services (AWS) servers in Mumbai. These
              outside companies process it for us:
            </p>
            <ul className="cp-list">
              <li>
                <strong>Amazon Web Services (AWS), Mumbai:</strong> hosts the site, its database and
                its backups, and sends the site&apos;s emails (booking confirmations, cancellations,
                password resets and the acknowledgement of your messages).
              </li>
              <li>
                <strong>Razorpay:</strong> takes your payment and sends refunds. Razorpay&apos;s own
                privacy policy covers the details you enter on its payment form.
              </li>
              <li>
                <strong>YouTube (Google):</strong> the course videos and the background video on the
                home page are played from YouTube in its privacy-enhanced mode
                (youtube-nocookie.com). To show them, your browser connects to YouTube, and YouTube
                may store information in your browser when a video plays. Google&apos;s privacy
                policy applies to that.
              </li>
            </ul>
            <p>
              Messages you send through the contact form are also emailed to {OPERATOR_NAME}&apos;s
              own inbox so our team can reply from there.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="pp-how-long">
            <h2 id="pp-how-long">How long we keep it</h2>
            <ul className="cp-list">
              <li>
                Your account, bookings and payment records: while your account exists, and after
                that for as long as Indian tax and accounting law requires us to keep records of
                payments.
              </li>
              <li>
                Video emails, viewing statistics and contact-form messages: until you ask us to
                delete them.
              </li>
              <li>Abuse-protection counters: a few hours at most.</li>
              <li>
                Backups of the database: each nightly backup is deleted after 30 days, so data you
                ask us to delete disappears from the backups within 30 days.
              </li>
            </ul>
          </section>

          <section className="cp-section" aria-labelledby="pp-cookies">
            <h2 id="pp-cookies">Cookies and browser storage</h2>
            <p>
              We use no advertising or tracking cookies. The only cookies we set are the ones that
              keep you signed in and protect the sign-in form. The sign-in cookie is removed when
              you sign out, and a sign-in ends by itself after 30 days without a visit.
            </p>
            <p>The site also keeps three small items in your browser&apos;s storage:</p>
            <ul className="cp-list">
              <li>
                a note that you have already entered your email for the videos, with that email, so
                we don&apos;t ask again;
              </li>
              <li>a random identifier used to count video views per browser;</li>
              <li>whether you closed the booking bar on the webinar page (for this visit only).</li>
            </ul>
            <p>
              You can clear them at any time in your browser settings. The videos then ask for your
              email again. Razorpay&apos;s payment form and YouTube&apos;s player may set their own
              cookies when you use them.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="pp-rights">
            <h2 id="pp-rights">Your choices and rights</h2>
            <p>
              You can see your bookings any time in <Link href={BOOKINGS_PATH}>My bookings</Link>.
              To get a copy of the data we hold about you, correct it, have it deleted, or stop our
              update emails, email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> from the
              address concerned. We&apos;ll reply within 30 days. We may need to keep payment
              records that the law requires, even after you ask us to delete your account.
            </p>
            <p>
              If you are unhappy with our answer, you can also complain to the data protection
              authority in India.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="pp-security">
            <h2 id="pp-security">Security</h2>
            <p>
              The site is served only over an encrypted connection (HTTPS), passwords are stored
              hashed, and only {OPERATOR_NAME}&apos;s staff who run the site can see your data.
            </p>
          </section>

          <section className="cp-section" aria-labelledby="pp-changes">
            <h2 id="pp-changes">Changes to this policy</h2>
            <p>
              If we change how we use your data, we&apos;ll update this page and the date below. See
              also our <Link href={TERMS_PATH}>Terms &amp; Conditions</Link>, or{" "}
              <Link href={CONTACT_PATH}>contact us</Link> with any question.
            </p>
          </section>

          <p className="cp-updated">Last updated: {LAST_UPDATED}</p>
        </div>
      </main>
    </SiteShell>
  );
}
