// Cart/checkout price PREVIEW. Uses the same pure function as the server (lib/pricing.ts) so what the user
// sees while changing the country code matches what the server computes at booking time. The server always
// recomputes and never trusts an amount sent by the browser.
import { computeMinorAmounts, type MinorAmounts } from "./pricing";
import type { CartItem } from "./types";

export interface PricedCart {
  lines: { item: CartItem; amount: MinorAmounts }[];
  /** Null for an empty cart. All lines share one currency (decided by the country code). */
  total: MinorAmounts | null;
}

export function priceCart(cart: CartItem[], countryDial: string): PricedCart {
  const lines = cart.map((item) => ({
    item,
    amount: computeMinorAmounts(countryDial, item.prices),
  }));
  if (!lines.length) return { lines, total: null };
  const total = lines.reduce<MinorAmounts>(
    (t, l) => ({
      currency: l.amount.currency,
      baseMinor: t.baseMinor + l.amount.baseMinor,
      gstMinor: t.gstMinor + l.amount.gstMinor,
      totalMinor: t.totalMinor + l.amount.totalMinor,
    }),
    { currency: lines[0].amount.currency, baseMinor: 0, gstMinor: 0, totalMinor: 0 },
  );
  return { lines, total };
}
