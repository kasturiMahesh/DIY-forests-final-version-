"use client";

import { SHOW_PROJECTS_GALLERY, SHOW_REVIEWS } from "@/lib/section-flags";
import { useHomePrefix } from "@/lib/use-home-prefix";
import { BrandMark } from "./Icons";

export function Footer() {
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
            forests using the Miyawaki method since 2011, founded by Shubhendu Sharma. Headquartered
            in Kashipur, Uttarakhand — our mission is to bring back lost native forests.
          </p>
        </div>
        <div>
          <h4>Explore</h4>
          <ul>
            <li>
              <a href={`${home}#trainees`}>Trainees</a>
            </li>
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
          {/* TODO: wire real Help / Refund / Contact pages in a later pass (placeholders in the reference). */}
          <ul>
            <li>
              <a href="#" onClick={(e) => e.preventDefault()}>
                Help centre
              </a>
            </li>
            <li>
              <a href="#" onClick={(e) => e.preventDefault()}>
                Refund policy
              </a>
            </li>
            <li>
              <a href="#" onClick={(e) => e.preventDefault()}>
                Contact us
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="wrap foot-bottom">
        {/* PLACEHOLDER copy: owner to replace with approved company wording. */}
        <span>
          © 2026 DIY Forests. Helping people grow native forests using the Miyawaki method.
        </span>
        <span>Made with the Miyawaki method in mind 🌱</span>
      </div>
    </footer>
  );
}
