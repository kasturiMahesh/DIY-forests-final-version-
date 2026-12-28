// The cancellation refund policy, in ONE place. Framework-free so the policy page, the customer's cancel dialog
// and the server's cancel route all use the same numbers. The server always recomputes with its own clock and
// never trusts a percent or an amount sent by the browser.
//
// Days are exact 24-hour periods from the moment of cancellation to the session start, so "10 days" means
// 10 x 24 hours. (IST has no daylight saving, so this also matches calendar days in India.)

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Cancel at least this many days before the start for a full refund. */
export const FULL_REFUND_DAYS = 10;
/** Cancel at least this many days (but less than FULL_REFUND_DAYS) before the start for a half refund. */
export const HALF_REFUND_DAYS = 5;
/** Banks usually take this long to show a refund, after Razorpay processes it. */
export const REFUND_BANK_DAYS = "5 to 7 working days";

export type RefundPercent = 0 | 50 | 100;

/** The refund a cancellation made at `cancelledAt` earns for a session starting at `startsAt`. */
export function refundPercentFor(startsAt: Date, cancelledAt: Date): RefundPercent {
  const ahead = startsAt.getTime() - cancelledAt.getTime();
  if (ahead >= FULL_REFUND_DAYS * DAY_MS) return 100;
  if (ahead >= HALF_REFUND_DAYS * DAY_MS) return 50;
  return 0;
}

/** The refund in minor units (paise / cents). Integer maths only: 50% rounds DOWN to the minor unit. */
export function refundAmountFor(totalAmountMinor: number, percent: RefundPercent): number {
  if (!Number.isInteger(totalAmountMinor) || totalAmountMinor < 0) {
    throw new Error(`Invalid amount ${totalAmountMinor}`);
  }
  if (percent === 100) return totalAmountMinor;
  if (percent === 50) return Math.floor(totalAmountMinor / 2);
  return 0;
}
