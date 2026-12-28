import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { SiteShell } from "@/components/SiteShell";
import {
  MIYAWAKI_AWARDS,
  MIYAWAKI_BIOGRAPHY,
  MIYAWAKI_FACTS,
  MIYAWAKI_METHOD_INTRO,
  MIYAWAKI_STEPS,
} from "@/lib/miyawaki-content";

export const metadata: Metadata = {
  title: "Akira Miyawaki — DIY Forests",
  description:
    "Akira Miyawaki (1928–2021), the Japanese botanist who created the Miyawaki method of growing dense native forests: his life, the method and his awards.",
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
            <h1>Akira Miyawaki</h1>
            <p className="am-dates">1928 – 2021</p>
            <p className="am-lede">Japanese botanist, creator of the Miyawaki method</p>
          </div>
        </section>

        <section className="am-gallery" aria-labelledby="am-photos-heading">
          <div className="wrap">
            <h2 id="am-photos-heading" className="sr-only">
              Photograph
            </h2>
            <figure className="am-photo">
              <Image
                src="/images/miyawaki/akira-miyawaki-sapling.webp"
                alt="Akira Miyawaki in a straw hat and orange jacket, holding a microphone and a native sapling in a pot against a blue sky."
                width={960}
                height={699}
                priority
                sizes="(max-width: 960px) 100vw, 960px"
              />
            </figure>
          </div>
        </section>

        <hr className="divider" />

        <section id="biography" aria-labelledby="am-bio-heading">
          <div className="wrap">
            <div className="section-head">
              <div>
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
          </div>
        </section>

        <hr className="divider" />

        <section id="recognition" aria-labelledby="am-awards-heading">
          <div className="wrap">
            <div className="section-head">
              <div>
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
            <div className="founder-cta">
              <Link className="btn btn-primary" href="/">
                Back to DIY Forests
              </Link>
            </div>
            <p className="am-cite">
              Biographical information adapted from{" "}
              <a
                href="https://en.wikipedia.org/wiki/Akira_Miyawaki"
                target="_blank"
                rel="noopener noreferrer"
              >
                Wikipedia
              </a>
              .
            </p>
          </div>
        </section>
      </main>
    </SiteShell>
  );
}
