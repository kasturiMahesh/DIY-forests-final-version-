"use client";

// The /webinar page's live numbers. Same source as the home page's WebinarSection: GET /api/webinar via the
// UIProvider (date, price, seats remaining), so both pages always agree.
import Link from "next/link";
import { formatWebinarDateTimeIST } from "@/lib/format";
import { WEBINAR } from "@/lib/mock-data";
import { computeGstPaise, formatMinor, GST_RATE_PERCENT } from "@/lib/pricing";
import { useUI } from "@/lib/ui-context";
import { WebinarCountdown } from "../WebinarSection";
import { StickyBooking } from "./StickyBooking";

const RESERVE_URL = "/?reserve=webinar#webinar";

function useLive() {
  const { webinar: w, webinarStatus, seatsLeft } = useUI();
  const date = w
    ? formatWebinarDateTimeIST(new Date(w.startsAt))
    : webinarStatus === "loading"
      ? "Loading…"
      : "No webinar scheduled yet";
  const price = w ? formatMinor("INR", w.pricePaise) : "";
  const priceNote = w
    ? `+ ${GST_RATE_PERCENT}% GST = ${formatMinor("INR", w.pricePaise + computeGstPaise(w.pricePaise))} in India · ${formatMinor("USD", w.priceUsdCents)} (no GST) in other countries`
    : "";
  const seats = w
    ? seatsLeft > 0
      ? `Only ${seatsLeft} of ${w.capacity} seats left`
      : "Fully booked"
    : "";
  return { w, date, price, priceNote, seats, soldOut: !!w && seatsLeft <= 0 };
}

export function HeroLive() {
  const { w, date, price, priceNote, seats, soldOut } = useLive();
  return (
    <>
      <div className="event-meta">
        <span>{date}</span>
        <span>{WEBINAR.format}</span>
        {w && (
          <span>
            {price} <small>{priceNote}</small>
          </span>
        )}
        {w && <span>{seats}</span>}
      </div>
      {w && (
        <WebinarCountdown
          startsAt={w.startsAt}
          className="countdown"
          statusClassName="countdown-status"
          itemClassName="countdown-item"
        />
      )}
      {w && !soldOut && (
        <Link className="wbtn" href={RESERVE_URL}>
          Reserve My Seat — {price}
        </Link>
      )}
    </>
  );
}

export function QaLive() {
  const { w, date, price, soldOut } = useLive();
  return (
    <div className="qa-details">
      <div>
        <strong>{date}</strong>
        <br />
        <span>Live online</span>
      </div>
      {w && <span className="qa-price">{price}</span>}
      {w && !soldOut && (
        <Link className="wbtn" href={RESERVE_URL}>
          Reserve My Seat
        </Link>
      )}
    </div>
  );
}

export function StickyLive() {
  const { w, date, price, soldOut } = useLive();
  if (!w || soldOut) return null;
  return <StickyBooking date={date} price={price} reserveUrl={RESERVE_URL} />;
}
