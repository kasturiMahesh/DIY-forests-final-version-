"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { HOLD_MINUTES } from "@/lib/booking-constants";
import { GST_RATE_PERCENT } from "@/lib/pricing";
import { FULL_REFUND_DAYS, HALF_REFUND_DAYS } from "@/lib/refund-policy";
import { BOOKINGS_PATH, SIGN_UP_PATH } from "@/lib/auth-routes";
import { CONTACT_PATH, REFUND_POLICY_PATH } from "@/lib/support-info";

interface Faq {
  q: string;
  /** Plain paragraphs, so the search can match the answer text too. */
  a: string[];
  link?: { href: string; label: string };
}
interface FaqGroup {
  id: string;
  title: string;
  items: Faq[];
}

// Every answer describes how the site actually works today. Keep it in step with the code.
const GROUPS: FaqGroup[] = [
  {
    id: "videos",
    title: "Videos",
    items: [
      {
        q: "Are the videos free?",
        a: [
          "Yes. The forest creation video course is free to watch, chapter by chapter, from forest survey to growth monitoring.",
        ],
      },
      {
        q: "Which languages are the videos in?",
        a: [
          "English, Hindi and Punjabi. Use the language buttons above the videos to switch. The whole course changes to the language you pick.",
        ],
      },
      {
        q: "Why do I need to enter my email to watch?",
        a: [
          "The first time you open a video, we ask for your email address. After that, the videos are unlocked in that browser and you can watch them all.",
          "We only use the email to send you occasional updates about DIY Forests. No spam. You don't need an account to watch.",
        ],
      },
      {
        q: "I entered my email but the videos are locked again.",
        a: [
          "The unlock is remembered by your browser. A different browser or device, a private window, or clearing your browser data will ask for your email again. Just enter it once more.",
        ],
      },
    ],
  },
  {
    id: "webinar",
    title: "Monthly webinar",
    items: [
      {
        q: "What is the monthly webinar?",
        a: [
          "A live online session, held once a month. It's an open Q&A introduction to the Miyawaki Method. The date and time of the next one are shown on the home page.",
        ],
      },
      {
        q: "How do I book a seat?",
        a: [
          "Press Reserve my seat on the home page, sign in (or create an account), add your phone number and location, then pay. Your seat is confirmed once the payment goes through.",
        ],
      },
      {
        q: "How long is my seat held while I pay?",
        a: [
          `${HOLD_MINUTES} minutes. If you don't finish paying in that time, the seat is released for someone else. You can start again as long as seats are left.`,
        ],
      },
      {
        q: "How much does it cost?",
        a: [
          `In India the price is in rupees, plus ${GST_RATE_PERCENT}% GST. In every other country it's a flat price in US dollars, with no GST. The current prices are shown on the webinar card on the home page.`,
          "Which price you pay is decided by the country code of the phone number you enter at checkout: +91 is charged in rupees, every other code in US dollars.",
        ],
      },
      {
        q: "How can I pay?",
        a: [
          "Payments go through Razorpay's secure checkout. You can use the methods it offers, such as cards and UPI. We never see or store your card details.",
        ],
      },
      {
        q: "My payment failed, or I closed the payment window. What now?",
        a: [
          "A failed payment is not charged. Your booking stays unpaid, and you can try again from the webinar card.",
          `If you close the payment window, your seat stays held for the rest of the ${HOLD_MINUTES} minutes, so you can reopen checkout and pay. After that, start a new booking.`,
        ],
      },
      {
        q: "How do I know my booking is confirmed?",
        a: [
          "Once your payment is received, your booking shows as Confirmed in My bookings and we send a confirmation email to the address on your account. We email the joining link before the session.",
        ],
        link: { href: BOOKINGS_PATH, label: "Go to My bookings" },
      },
      {
        q: "Where can I see my bookings?",
        a: [
          "Sign in and open My bookings from the account menu at the top of the page. It lists every booking with its status and amount.",
        ],
        link: { href: BOOKINGS_PATH, label: "Go to My bookings" },
      },
    ],
  },
  {
    id: "account",
    title: "Your account",
    items: [
      {
        q: "How do I create an account?",
        a: [
          "Choose Create an account, then enter your name, email address and a password of at least 12 characters. You're signed in straight away.",
        ],
        link: { href: SIGN_UP_PATH, label: "Create an account" },
      },
      {
        q: "How do I sign in?",
        a: ["Use Sign in at the top of the page, with your email address and password."],
      },
      {
        q: "I forgot my password.",
        a: [
          "On the sign-in page, choose Forgot password? and enter your email address. If there's an account for it, we email you a link to set a new password. The link works once and expires after 30 minutes.",
          "Changing your password signs you out on your other devices.",
        ],
      },
      {
        q: "Why do I need an account to book the webinar?",
        a: [
          "Your account keeps your booking safe and in one place. It lets us send your confirmation and joining details, and lets you see or cancel your booking later. You don't need an account to watch the videos.",
        ],
      },
    ],
  },
  {
    id: "refunds",
    title: "Cancellations and refunds",
    items: [
      {
        q: "Can I cancel my booking?",
        a: [
          "Yes. Open My bookings and choose Cancel booking. Before you confirm, you'll see exactly how much will be refunded.",
        ],
        link: { href: BOOKINGS_PATH, label: "Go to My bookings" },
      },
      {
        q: "How much will I get back?",
        a: [
          `Cancel ${FULL_REFUND_DAYS} or more days before the webinar starts for a full refund. Cancel at least ${HALF_REFUND_DAYS} but less than ${FULL_REFUND_DAYS} days before for a half refund. Less than ${HALF_REFUND_DAYS} days before, there's no refund.`,
          "If we cancel or reschedule a webinar, you get a full refund.",
        ],
        link: { href: REFUND_POLICY_PATH, label: "Read the full refund policy" },
      },
      {
        q: "When will my refund arrive?",
        a: [
          "Refunds go back to the payment method you used. Banks usually take 5 to 7 working days to show it.",
        ],
        link: { href: REFUND_POLICY_PATH, label: "Read the full refund policy" },
      },
    ],
  },
];

const norm = (s: string) => s.toLowerCase().normalize("NFKD");

export function HelpCentre() {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const q = norm(query.trim());

  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({
        ...g,
        items: q
          ? g.items.filter((f) => norm([g.title, f.q, ...f.a].join(" ")).includes(q))
          : g.items,
      })).filter((g) => g.items.length > 0),
    [q],
  );
  const count = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <>
      <div className="help-search" role="search">
        <label htmlFor={searchId}>Search the questions</label>
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="For example: refund, password, Hindi"
          autoComplete="off"
          maxLength={100}
        />
        <p className="help-count" aria-live="polite">
          {q ? `${count} question${count === 1 ? "" : "s"} found` : ""}
        </p>
      </div>

      {groups.length === 0 && (
        <div className="cp-card">
          <p>
            No questions match &ldquo;{query.trim()}&rdquo;. Try another word, or{" "}
            <Link href={CONTACT_PATH}>contact us</Link>.
          </p>
        </div>
      )}

      {groups.map((g) => (
        <section className="help-group" key={g.id} aria-labelledby={`help-${g.id}`}>
          <h2 id={`help-${g.id}`}>{g.title}</h2>
          {g.items.map((f) => (
            // Open every match while searching, so the answers are visible straight away.
            <details className="help-item" key={f.q} open={q ? true : undefined}>
              <summary>{f.q}</summary>
              <div className="help-answer">
                {f.a.map((p) => (
                  <p key={p.slice(0, 40)}>{p}</p>
                ))}
                {f.link && (
                  <p>
                    <Link href={f.link.href}>{f.link.label}</Link>
                  </p>
                )}
              </div>
            </details>
          ))}
        </section>
      ))}

      <section className="help-group" aria-labelledby="help-more">
        <h2 id="help-more">Still need help?</h2>
        <div className="cp-card">
          <p>Can&apos;t find your answer? Send us a message and we&apos;ll get back to you.</p>
          <Link className="btn btn-primary" href={CONTACT_PATH}>
            Contact us
          </Link>
        </div>
      </section>
    </>
  );
}
