"use client";

import Link from "next/link";
import { SHOW_FOREST_MAKERS, SHOW_PROJECTS_GALLERY, SHOW_REVIEWS } from "@/lib/section-flags";
import { useHomePrefix } from "@/lib/use-home-prefix";
import {
  CONTACT_PATH,
  HELP_PATH,
  PRIVACY_PATH,
  REFUND_POLICY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL,
  TERMS_PATH,
} from "@/lib/support-info";
import { BrandMark } from "./Icons";

/** `year` comes from SiteShell (a server component), so the server and the browser show the same value. */
export function Footer({ year }: { year: number }) {
  const home = useHomePrefix();
  return (
    <footer className="site">
      <div className="wrap">
        <div>
          <div className="brand" style={{ color: "var(--on-forest)", marginBottom: 14 }}>
            <BrandMark inverse />
            <span style={{ color: "var(--on-forest)" }}>
              DIY Forests
              <br />
              <small style={{ color: "var(--footer-muted)" }}>BY SHUBHENDU SHARMA</small>
            </span>
          </div>
          <p>
            DIY Forests is the training platform from Afforestt, who have been growing native
            forests using the Miyawaki Method since 2011, founded by Shubhendu Sharma. Headquartered
            in Kashipur, Uttarakhand — our mission is to bring back lost native forests.
          </p>
          <ul className="foot-contact">
            <li>
              Email: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </li>
            <li>
              Phone: <a href={`tel:${SUPPORT_PHONE_TEL}`}>{SUPPORT_PHONE_DISPLAY}</a>
            </li>
          </ul>
        </div>
        <div>
          <h4>Explore</h4>
          <ul>
            {SHOW_FOREST_MAKERS && (
              <li>
                <a href={`${home}#trainees`}>Trainees</a>
              </li>
            )}
            {SHOW_PROJECTS_GALLERY && (
              <li>
                <a href={`${home}#programs`}>Projects</a>
              </li>
            )}
            <li>
              <a href={`${home}#webinar`}>Monthly webinar</a>
            </li>
            {SHOW_REVIEWS && (
              <li>
                <a href={`${home}#reviews`}>Reviews</a>
              </li>
            )}
          </ul>
        </div>
        <div>
          <h4>Support</h4>
          <ul>
            <li>
              <Link href={HELP_PATH}>Help centre</Link>
            </li>
            <li>
              <Link href={REFUND_POLICY_PATH}>Refund policy</Link>
            </li>
            <li>
              <Link href={CONTACT_PATH}>Contact us</Link>
            </li>
            <li>
              <Link href={TERMS_PATH}>Terms &amp; Conditions</Link>
            </li>
            <li>
              <Link href={PRIVACY_PATH}>Privacy Policy</Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="wrap foot-bottom">
        {/* PLACEHOLDER copy: owner to replace with approved company wording. */}
        <span>
          © {year} DIY Forests. Helping people grow native forests using the Miyawaki Method.
        </span>
        <span>Made with the Miyawaki Method in mind 🌱</span>
      </div>
    </footer>
  );
}
