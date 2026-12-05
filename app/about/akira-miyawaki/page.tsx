import type { Metadata } from "next";
import Link from "next/link";
import { MiyawakiCarousel } from "@/components/about/MiyawakiCarousel";
import { SiteShell } from "@/components/SiteShell";
import {
  MIYAWAKI_AWARDS,
  MIYAWAKI_BIOGRAPHY,
  MIYAWAKI_CLAIMS,
  MIYAWAKI_CRITICISM,
  MIYAWAKI_FACTS,
  MIYAWAKI_METHOD_INTRO,
  MIYAWAKI_SLIDES,
  MIYAWAKI_SOURCES,
  MIYAWAKI_STEPS,
} from "@/lib/miyawaki-content";

export const metadata: Metadata = {
  title: "Akira Miyawaki — DIY Forests",
  description:
    "Akira Miyawaki (1928–2021), the Japanese botanist who created the Miyawaki method of growing dense native forests: his life, the method, its critics and his awards.",
};

export default function AkiraMiyawakiPage() {
  return (
    <SiteShell>
      <main id="top" className="am">
        <section className="am-intro">
          <div className="wrap">
            <Link href="/" className="am-back">
              ← Back to home
            </Link>
            <span className="section-tag">Botanist</span>
            <h1>Akira Miyawaki</h1>
            <p className="am-dates">1928 – 2021</p>
            <p className="am-lede">Japanese botanist, creator of the Miyawaki method</p>
          </div>
        </section>

        <section className="am-gallery" aria-labelledby="am-photos-heading">
          <div className="wrap">
            <h2 id="am-photos-heading" className="sr-only">
              Photographs
            </h2>
            <MiyawakiCarousel slides={MIYAWAKI_SLIDES} />
          </div>
        </section>

        <hr className="divider" />

        <section id="biography" aria-labelledby="am-bio-heading">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="section-tag">His life</span>
                <h2 id="am-bio-heading">Biography</h2>
              </div>
            </div>
            <div className="am-two-col">
              <div className="am-prose">
                {MIYAWAKI_BIOGRAPHY.map((p) => (
                  <p key={p.slice(0, 40)}>{p}</p>
                ))}
                <p className="am-connection">
                  <strong>Connection to DIY Forests:</strong> Shubhendu Sharma, the trainer behind
                  DIY Forests, met Akira Miyawaki in 2008 and worked with Miyawaki&apos;s team in
                  2009.
                </p>
              </div>
              <aside className="founder-card am-facts" aria-label="Key facts">
                <div className="story-label">AT A GLANCE</div>
                <dl>
                  {MIYAWAKI_FACTS.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </aside>
            </div>
          </div>
        </section>

        <hr className="divider" />

        <section id="method" aria-labelledby="am-method-heading">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="section-tag">His work</span>
                <h2 id="am-method-heading">The Miyawaki method</h2>
              </div>
            </div>
            <div className="am-prose">
              {MIYAWAKI_METHOD_INTRO.map((p) => (
                <p key={p.slice(0, 40)}>{p}</p>
              ))}
            </div>

            <h3 className="am-h3">How it works</h3>
            <ol className="am-steps">
              {MIYAWAKI_STEPS.map((s, i) => (
                <li className="am-step" key={s.title}>
                  <span className="am-step-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h4>{s.title}</h4>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>

            <h3 className="am-h3">What it claims to achieve</h3>
            <div className="am-prose">
              {MIYAWAKI_CLAIMS.map((p) => (
                <p key={p.slice(0, 40)}>{p}</p>
              ))}
            </div>

            <div className="am-note" role="note">
              <h3 className="am-h3">Criticism and caveats</h3>
              <p>
                The method is not uncontested, and the claims above are Miyawaki&apos;s own. Critics
                have raised several concerns:
              </p>
              <ul>
                {MIYAWAKI_CRITICISM.map((c) => (
                  <li key={c.slice(0, 40)}>{c}</li>
                ))}
              </ul>
              <p>
                Supporters see a fast way to restore native cover on damaged land; critics argue the
                long-term results and the costs deserve closer scrutiny.
              </p>
            </div>
          </div>
        </section>

        <hr className="divider" />

        <section id="recognition" aria-labelledby="am-awards-heading">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="section-tag">Honours</span>
                <h2 id="am-awards-heading">Recognition</h2>
              </div>
            </div>
            <ul className="am-awards">
              {MIYAWAKI_AWARDS.map((a) => (
                <li className="milestone" key={a.year + a.name}>
                  <span className="milestone-year">{a.year}</span>
                  <span className="milestone-text">
                    {a.name}
                    {a.note && <span className="am-award-note">{a.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <hr className="divider" />

        <section id="sources" aria-labelledby="am-sources-heading">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="section-tag">References</span>
                <h2 id="am-sources-heading">Sources</h2>
              </div>
            </div>
            <ul className="am-sources">
              {MIYAWAKI_SOURCES.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.label}
                  </a>
                  {s.note && <span> — {s.note}</span>}
                </li>
              ))}
              <li>
                Photographs: Wikimedia Commons, each credited and licensed (CC BY-SA 4.0) in the
                caption under the image.
              </li>
            </ul>
            <div className="founder-cta">
              <Link className="btn btn-primary" href="/">
                Back to DIY Forests
              </Link>
            </div>
          </div>
        </section>
      </main>
    </SiteShell>
  );
}
