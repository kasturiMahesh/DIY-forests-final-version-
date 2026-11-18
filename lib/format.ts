import type { CartItem, Currency } from "./types";

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const money = (n: number, currency: Currency = "INR") =>
  currency === "USD" ? "$" + n.toLocaleString("en-US") : "₹" + n.toLocaleString("en-IN");

export function nextWeekdayDates(weekday: number, count: number, intervalWeeks: number): Date[] {
  const out: Date[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1);
  for (let i = 0; i < count; i++) {
    out.push(new Date(d));
    d.setDate(d.getDate() + 7 * intervalWeeks);
  }
  return out;
}

export const fmtShort = (d: Date) =>
  `${WEEKDAY_SHORT[d.getDay()]}, ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
export const fmtRange = (start: Date, end: Date) =>
  `${start.getDate()}–${end.getDate()} ${MONTH_SHORT[end.getMonth()]}`;
export const addDays = (d: Date, n: number) => {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
};

/** "Tue, 13 Oct · 6:30 PM" — same output as webinar-data.js formatDateTime. */
export function formatWebinarDateTime(date: Date): string {
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${WEEKDAY_SHORT[date.getDay()]}, ${date.getDate()} ${MONTH_SHORT[date.getMonth()]} · ${time}`;
}

export function countdown(target: Date, now: Date) {
  const remaining = Math.max(0, target.getTime() - now.getTime());
  const seconds = Math.floor(remaining / 1000);
  return {
    days: Math.floor(seconds / 86400),
    hours: Math.floor((seconds % 86400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
    complete: remaining === 0,
  };
}

export interface CartTotal {
  currency: Currency;
  subtotal: number;
  gst: number;
  total: number;
}

export function cartTotals(items: CartItem[]): CartTotal[] {
  const totals: CartTotal[] = [];
  items.forEach((item) => {
    let group = totals.find((t) => t.currency === item.currency);
    if (!group) {
      group = { currency: item.currency, subtotal: 0, gst: 0, total: 0 };
      totals.push(group);
    }
    group.subtotal += item.price;
  });
  totals.forEach((g) => {
    g.gst = Math.round(g.subtotal * 0.18);
    g.total = g.subtotal + g.gst;
  });
  return totals;
}

export const formatCartTotals = (totals: CartTotal[], key: "subtotal" | "gst" | "total") =>
  totals
    .map((g) =>
      totals.length > 1 ? `${g.currency} ${money(g[key], g.currency)}` : money(g[key], g.currency),
    )
    .join(" · ");
