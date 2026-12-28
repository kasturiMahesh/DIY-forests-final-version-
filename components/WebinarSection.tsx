"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { WEBINAR_RESERVE_PATH } from "@/lib/auth-routes";
import { useRequireSession } from "@/lib/use-require-session";
import { countdown, formatWebinarDateTimeIST } from "@/lib/format";
import { computeGstPaise, formatMinor, GST_RATE_PERCENT } from "@/lib/pricing";
import { WEBINAR } from "@/lib/mock-data";
import { useUI } from "@/lib/ui-context";

/** Live countdown; renders nothing until mounted to avoid a server/client time mismatch. */
export function WebinarCountdown({
  className,
  statusClassName,
  itemClassName,
  startsAt = WEBINAR.startsAt,
}: {
  className: string;
  statusClassName: string;
  itemClassName: string;
  /** Defaults to the static page copy; the home section passes the real session time. */
  startsAt?: string;
}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const label = "Time until the webinar";
  if (!now) return <div className={className} aria-label={label} aria-live="off" />;
  const c = countdown(new Date(startsAt), now);
  if (c.complete)
    return (
      <div className={statusClassName} aria-label={label} aria-live="off">
        Webinar starting soon
      </div>
    );
  const units: [number, string][] = [
    [c.days, "DAYS"],
    [c.hours, "HOURS"],
    [c.minutes, "MINUTES"],
    [c.seconds, "SECONDS"],
  ];
  return (
    <div className={className} aria-label={label} aria-live="off">
      {units.map(([v, name]) => (
        <span className={itemClassName} key={name}>
          <strong>{String(v).padStart(2, "0")}</strong>
          <span>{name}</span>
        </span>
      ))}
    </div>
  );
}

export function WebinarSection() {
  const { webinar, webinarStatus, seatsLeft, cart, addToCart, openCart } = useUI();
  const { status } = useSession();
  const requireSession = useRequireSession();
  const autoReserved = useRef(false);
  const w = webinar;
  const date = w ? formatWebinarDateTimeIST(new Date(w.startsAt)) : "";
  const pct = w ? Math.max(4, Math.round((seatsLeft / w.capacity) * 100)) : 0;
  const soldOut = !!w && seatsLeft <= 0;

  const onReserve = async (trigger?: HTMLElement | null) => {
    if (!w) return;
    // Booking needs an account: signed-out visitors go to sign-in and come back to this same flow.
    if (!(await requireSession(WEBINAR_RESERVE_PATH))) return;
    if (seatsLeft <= 0) return;
    // One webinar seat per cart: if it is already there, just show the cart.
    if (cart.some((i) => i.productId === "webinar")) return openCart(trigger);
    addToCart(
      {
        title: w.title,
        prices: { pricePaise: w.pricePaise, priceUsdCents: w.priceUsdCents },
        sessionId: w.id,
        meta: date,
        art: WEBINAR.thumbnail,
        productId: "webinar",
      },
      trigger,
    );
  };

  // The reference opens the page with ?reserve=webinar to auto-click "Reserve my seat". Wait until the
  // session state is known, then run once (so a signed-out visitor is sent to sign-in, and a signed-in
  // one gets the seat reserved).
  useEffect(() => {
    if (status === "loading" || !w || autoReserved.current) return;
    if (new URLSearchParams(window.location.search).get("reserve") !== "webinar") return;
    autoReserved.current = true;
    void onReserve(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, w]);

  return (
    <section id="webinar">
      <div className="wrap">
        <div className="section-head">
          <div>
            <h2>Monthly webinar</h2>
            <p className="videos-intro">Monthly Webinar for All the Forest Enthusiasts</p>
          </div>
        </div>
        <div className="webinar-banner">
          <a
            className="webinar-details-link"
            href="/webinar"
            aria-label="Learn more about the Monthly Webinar"
          >
            <div className="webinar-icon">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect
                  x="3"
                  y="5"
                  width="18"
                  height="16"
                  rx="2"
                  stroke="var(--on-forest)"
                  strokeWidth="1.8"
                />
                <path
                  d="M3 10h18M8 3v4M16 3v4"
                  stroke="var(--on-forest)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div className="webinar-mid">
              <span className="live-tag">
                <span className="pulse-dot" />
                NEXT WEBINAR
              </span>
              <h3>
                {w ? date : webinarStatus === "loading" ? "Loading…" : "No webinar scheduled yet"}
              </h3>
              <p style={{ marginBottom: ".3em" }}>
                An open Q&amp;A introduction to the Miyawaki Method.
              </p>
              {w && (
                <WebinarCountdown
                  startsAt={w.startsAt}
                  className="webinar-countdown"
                  statusClassName="webinar-countdown-status"
                  itemClassName="webinar-countdown-item"
                />
              )}
              {w && (
                <>
                  <div className="seat-bar">
                    <div className="seat-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <span style={{ fontSize: ".8rem", fontWeight: 600, color: "var(--ochre)" }}>
                    {seatsLeft > 0
                      ? `Only ${seatsLeft} of ${w.capacity} seats left`
                      : "Fully booked — join the next one"}
                  </span>
                </>
              )}
            </div>
          </a>
          <div className="webinar-right">
            {w && (
              <dl className="price-table" aria-label="Seat price">
                <div className="price-row">
                  <dt>
                    India
                    <span>
                      {formatMinor("INR", w.pricePaise)} + {GST_RATE_PERCENT}% GST (
                      {formatMinor("INR", computeGstPaise(w.pricePaise))})
                    </span>
                  </dt>
                  <dd>{formatMinor("INR", w.pricePaise + computeGstPaise(w.pricePaise))}</dd>
                </div>
                <div className="price-row">
                  <dt>
                    Other countries
                    <span>Flat price, no GST</span>
                  </dt>
                  <dd>{formatMinor("USD", w.priceUsdCents)}</dd>
                </div>
              </dl>
            )}
            <button
              className="btn btn-primary"
              disabled={!w || soldOut}
              onClick={(e) => onReserve(e.currentTarget)}
            >
              {soldOut ? "Fully booked" : "Reserve my seat"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
