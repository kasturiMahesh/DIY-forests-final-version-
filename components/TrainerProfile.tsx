import Image from "next/image";
import Link from "next/link";
import { TRAINER } from "@/lib/mock-data";
import { Ted, withTed } from "./Ted";

export function TrainerProfile() {
  // TODO: replace with API call in backend pass
  const t = TRAINER;
  return (
    <section className="founder-story" id="about-shubhendu" aria-labelledby="shubhendu-heading">
      <div className="wrap founder-grid">
        <div className="founder-media">
          <div className="founder-photo">
            <Image
              src={t.image}
              alt={t.imageAlt}
              width={1024}
              height={768}
              sizes="(max-width: 820px) 420px, 360px"
            />
          </div>
        </div>
        <div className="founder-card">
          <div className="story-label">MEET YOUR TRAINER</div>
          <h2 id="shubhendu-heading">{t.name}</h2>
          <div className="story-copy">
            <p>{withTed(t.bio)}</p>
          </div>
          <div className="meta-line">{withTed(t.meta)}</div>
          <div className="milestones" aria-label="Key milestones in Shubhendu Sharma's journey">
            {t.milestones.map((m) =>
              m.href ? (
                <Link className="milestone milestone-link" href={m.href} key={m.year}>
                  <span className="milestone-year">{m.year}</span>
                  <span className="milestone-text">{m.text}</span>
                  <span className="milestone-more" aria-hidden="true">
                    Read about him →
                  </span>
                </Link>
              ) : (
                <div className="milestone" key={m.year}>
                  <span className="milestone-year">{m.year}</span>
                  <span className="milestone-text">{m.text}</span>
                </div>
              ),
            )}
          </div>
          <div className="founder-cta">
            <a
              className="btn btn-primary"
              href={t.tedUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Explore on <Ted onDark />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
