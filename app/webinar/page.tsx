import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { BrandMark } from "@/components/Icons";
import { ModalHost } from "@/components/ModalHost";
import { WebinarTrailer } from "@/components/webinar/WebinarTrailer";
import { UIProvider } from "@/lib/ui-context";
import { StickyBooking } from "@/components/webinar/StickyBooking";
import { WebinarCountdown } from "@/components/WebinarSection";
import { formatWebinarDateTime, money } from "@/lib/format";
import { WEBINAR, WEBINAR_RESOURCES } from "@/lib/mock-data";
import "../webinar.css";

export const metadata: Metadata = {
  title: "Monthly Webinar — DIY Forests",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F4F1E8",
};

const RESERVE_URL = "/?reserve=webinar#webinar";

export default function WebinarPage() {
  // TODO: replace with API call in backend pass
  const w = WEBINAR;
  const date = formatWebinarDateTime(new Date(w.startsAt));
  const price = money(w.price);

  return (
    <UIProvider>
      <div className="wp">
        <header className="site-header">
          <div className="wrap header-inner">
            <Link className="wbrand" href="/#top" aria-label="DIY Forests home">
              <BrandMark />
              <span>DIY Forests</span>
            </Link>
            <Link
              className="wbtn header-return"
              href="/#top"
              aria-label="Back to the main DIY Forests website"
            >
              Back to Main Website
            </Link>
          </div>
        </header>
        <main>
          <section className="webinar-hero">
            <div className="wrap hero-grid">
              <div className="hero-copy-wrap">
                <span className="eyebrow">DIY Forests · Live online</span>
                <h1>Learn to Grow a Forest</h1>
                <p className="hero-subheading">A simple introduction to growing native forests.</p>
                <p className="hero-copy">
                  Explore the basics of the Miyawaki Method through practical examples before
                  joining our live Q&amp;A webinar.
                </p>
                <div className="event-meta">
                  <span>{date}</span>
                  <span>{w.format}</span>
                  <span>{price}</span>
                </div>
                <WebinarCountdown
                  className="countdown"
                  statusClassName="countdown-status"
                  itemClassName="countdown-item"
                />
                <Link className="wbtn" href={RESERVE_URL}>
                  Reserve My Seat — {price}
                </Link>
              </div>
              <div className="hero-image">
                {/* Same email-gated player as the home page: no iframe until the gate is passed. */}
                <WebinarTrailer />
              </div>
            </div>
          </section>

          <section className="section" aria-labelledby="preview-heading">
            <div className="wrap">
              <div className="section-heading">
                <span className="section-kicker">Sample learning resources</span>
                <h2 id="preview-heading">A preview of what you&apos;ll learn</h2>
                <p>
                  Explore a few simple concepts from the Miyawaki Method before joining the live
                  session.
                </p>
              </div>
              <div className="resource-grid">
                {WEBINAR_RESOURCES.map((card) => (
                  <article className="resource-card" key={card.title}>
                    <div className="resource-image">
                      <Image
                        src={card.image}
                        alt={card.alt}
                        width={900}
                        height={560}
                        sizes="(max-width: 600px) 100vw, (max-width: 900px) 50vw, 380px"
                      />
                    </div>
                    <div className="resource-copy">
                      <span className="resource-label">{card.label}</span>
                      <h3>{card.title}</h3>
                      <p>{card.description}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section className="qa-section" aria-labelledby="qa-heading">
            <div className="wrap qa-inner">
              <div className="qa-copy">
                <span className="section-kicker">Live Q&amp;A</span>
                <h2 id="qa-heading">Still have questions?</h2>
                <p>
                  Join the live Q&amp;A and ask your questions about the Miyawaki Method, forest
                  creation, training options, or how to get started.
                </p>
              </div>
              <div className="qa-details">
                <div>
                  <strong>{date}</strong>
                  <br />
                  <span>Live online</span>
                </div>
                <span className="qa-price">{price}</span>
                <Link className="wbtn" href={RESERVE_URL}>
                  Reserve My Seat
                </Link>
              </div>
            </div>
          </section>
        </main>
        <footer className="site-footer">
          <div className="wrap footer-inner">
            <span>DIY Forests · A live introduction to the Miyawaki Method</span>
            <Link href="/">Return to DIY Forests</Link>
          </div>
        </footer>
        <StickyBooking date={date} price={price} reserveUrl={RESERVE_URL} />
      </div>
      <ModalHost />
    </UIProvider>
  );
}
