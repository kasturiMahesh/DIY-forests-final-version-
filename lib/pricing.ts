// Money maths in integer minor units (paise for INR, cents for USD), never floats.
// Framework-free so the SAME function powers the live price preview in the browser and the authoritative
// calculation on the server. The server always recomputes at booking time and never trusts a client amount.

export const GST_RATE_PERCENT = 18;
/** The only country code priced in INR (with GST). Every other code is a flat USD price, no GST. */
export const DOMESTIC_COUNTRY_CODE = "+91";

export type Currency = "INR" | "USD";

/** The two independent price points of a webinar session. */
export interface SessionPrices {
  /** India price per seat before GST, in paise. */
  pricePaise: number;
  /** International flat price per seat, in US cents (no GST). */
  priceUsdCents: number;
}

/** Display/response shape: field names follow the currency's minor unit. */
export type BookingAmount =
  | { currency: "INR"; basePaise: number; gstPaise: number; totalPaise: number }
  | { currency: "USD"; baseCents: number; gstCents: number; totalCents: number };

/** Currency-neutral form, as stored on the Booking row. */
export interface MinorAmounts {
  currency: Currency;
  baseMinor: number;
  gstMinor: number;
  totalMinor: number;
}

export function currencyForCountry(countryCode: string): Currency {
  return countryCode === DOMESTIC_COUNTRY_CODE ? "INR" : "USD";
}

/** GST rounded half-up to the nearest paise: Rs 149.00 -> GST 26.82, total 175.82. */
export function computeGstPaise(basePaise: number): number {
  return Math.floor((basePaise * GST_RATE_PERCENT + 50) / 100);
}

export function computeMinorAmounts(countryCode: string, prices: SessionPrices): MinorAmounts {
  if (currencyForCountry(countryCode) === "INR") {
    const gstMinor = computeGstPaise(prices.pricePaise);
    return {
      currency: "INR",
      baseMinor: prices.pricePaise,
      gstMinor,
      totalMinor: prices.pricePaise + gstMinor,
    };
  }
  return {
    currency: "USD",
    baseMinor: prices.priceUsdCents,
    gstMinor: 0,
    totalMinor: prices.priceUsdCents,
  };
}

export function toBookingAmount(m: MinorAmounts): BookingAmount {
  return m.currency === "INR"
    ? { currency: "INR", basePaise: m.baseMinor, gstPaise: m.gstMinor, totalPaise: m.totalMinor }
    : { currency: "USD", baseCents: m.baseMinor, gstCents: m.gstMinor, totalCents: m.totalMinor };
}

export function computeBookingAmount(countryCode: string, prices: SessionPrices): BookingAmount {
  return toBookingAmount(computeMinorAmounts(countryCode, prices));
}

export function toMinorAmounts(a: BookingAmount): MinorAmounts {
  return a.currency === "INR"
    ? { currency: "INR", baseMinor: a.basePaise, gstMinor: a.gstPaise, totalMinor: a.totalPaise }
    : { currency: "USD", baseMinor: a.baseCents, gstMinor: a.gstCents, totalMinor: a.totalCents };
}

/** "₹175.82" / "$9.99" */
export function formatMinor(currency: Currency, minor: number): string {
  const symbol = currency === "INR" ? "₹" : "$";
  return `${symbol}${(minor / 100).toFixed(2)}`;
}
