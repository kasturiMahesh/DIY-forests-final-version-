import Link from "next/link";
import { requireAdminPage } from "@/lib/admin";
import { fmtDateTime } from "@/lib/admin-format";
import { listLeads } from "@/lib/admin-queries";
import { parseLeadFilters } from "@/lib/lead-filters";

type SP = { language?: string; from?: string; to?: string; page?: string };
const LANG: Record<string, string> = { en: "English", hi: "Hindi", pa: "Punjabi" };

export default async function AdminVideoLeads({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdminPage("/admin/video-leads");
  const sp = await searchParams;
  const filters = parseLeadFilters((k) => sp[k as keyof SP]);
  const data = await listLeads({ ...filters, page: Number(sp.page) || 1 });
  const base = new URLSearchParams();
  if (filters.language) base.set("language", filters.language);
  if (sp.from && filters.from) base.set("from", sp.from);
  if (sp.to && filters.to) base.set("to", sp.to);
  const page = (n: number) =>
    `/admin/video-leads?${new URLSearchParams({ ...Object.fromEntries(base), page: String(n) })}`;

  return (
    <>
      <h1>Video leads</h1>
      <p className="adm-sub">
        Emails captured by the video gate. Every unlock is its own row, so the same email can appear
        more than once.
      </p>
      <form className="adm-filters" method="get">
        <label>
          Language
          <select name="language" defaultValue={filters.language ?? ""}>
            <option value="">All</option>
            {Object.entries(LANG).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          From (IST date)
          <input type="date" name="from" defaultValue={sp.from ?? ""} />
        </label>
        <label>
          To (IST date, inclusive)
          <input type="date" name="to" defaultValue={sp.to ?? ""} />
        </label>
        <button className="adm-btn" type="submit">
          Apply
        </button>
        <Link className="adm-btn secondary" href="/admin/video-leads">
          Reset
        </Link>
        <a
          className="adm-btn secondary"
          href={`/api/admin/video-leads/export${base.size ? `?${base}` : ""}`}
        >
          Export CSV ({data.total})
        </a>
      </form>

      {data.rows.length === 0 ? (
        <div className="adm-card adm-empty">No video leads match these filters.</div>
      ) : (
        <div className="adm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Language</th>
                <th>Unlocked</th>
                <th>Country</th>
                <th>Region</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((l) => (
                <tr key={l.id}>
                  <td>{l.email}</td>
                  <td>{LANG[l.language] ?? l.language}</td>
                  <td>{fmtDateTime(l.unlockedAt)}</td>
                  <td>{l.country ?? ""}</td>
                  <td>{l.region ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.pages > 1 && (
        <div className="adm-pager">
          {data.page > 1 && <Link href={page(data.page - 1)}>← Previous</Link>}
          <span>
            Page {data.page} of {data.pages} ({data.total} leads)
          </span>
          {data.page < data.pages && <Link href={page(data.page + 1)}>Next →</Link>}
        </div>
      )}
    </>
  );
}
