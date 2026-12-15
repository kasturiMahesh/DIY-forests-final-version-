// Shared by the video-leads page and its CSV export so the export is exactly "the currently filtered view".
import type { LeadFilters } from "./admin-queries";

const DAY_MS = 86_400_000;
const istStart = (ymd: string) => new Date(`${ymd}T00:00:00+05:30`);

/** language=en|hi|pa, from=YYYY-MM-DD, to=YYYY-MM-DD (inclusive); days are IST days. */
export function parseLeadFilters(get: (k: string) => string | undefined | null): LeadFilters {
  const language = get("language");
  const from = get("from");
  const to = get("to");
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  return {
    language: language === "en" || language === "hi" || language === "pa" ? language : undefined,
    from:
      from && ymd.test(from) && !Number.isNaN(istStart(from).getTime())
        ? istStart(from)
        : undefined,
    to:
      to && ymd.test(to) && !Number.isNaN(istStart(to).getTime())
        ? new Date(istStart(to).getTime() + DAY_MS)
        : undefined,
  };
}
