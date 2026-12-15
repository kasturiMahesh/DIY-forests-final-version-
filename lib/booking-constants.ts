// Constants shared by server and client code (kept dependency-free so browser bundles can import them).

/** A pending (unpaid) booking holds its seat for this long. Older pending bookings count as abandoned. */
export const HOLD_MINUTES = 15;
