// Public, client-safe shape of the bookable webinar session (served by GET /api/webinar).
export interface WebinarInfo {
  id: string;
  title: string;
  /** ISO-8601 UTC instant. */
  startsAt: string;
  /** India price per seat before GST, in paise. */
  pricePaise: number;
  /** Flat international price per seat, in US cents (no GST). */
  priceUsdCents: number;
  capacity: number;
  /** capacity minus (CONFIRMED + PENDING_PAYMENT created within the hold window). Never negative. */
  seatsLeft: number;
}
