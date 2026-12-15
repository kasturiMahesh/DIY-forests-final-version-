"use client";

import { useEffect, useRef, useState } from "react";
import { fmtSeconds } from "@/lib/admin-format";
import type { AnalyticsRow, AnalyticsSnapshot } from "@/lib/admin-analytics";

const POLL_MS = 20_000;
const LANG_NAME: Record<string, string> = { en: "English", hi: "Hindi", pa: "Punjabi" };
const LANG_COLOR: Record<string, string> = { en: "#2f7a4f", hi: "#c77f1f", pa: "#4b6cb7" };

function BarChart({ rows }: { rows: AnalyticsRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.views));
  return (
    <div className="adm-bars" role="img" aria-label="Views per video">
      {rows.map((r) => (
        <div className="adm-bar" key={r.videoId}>
          <span title={r.label}>{r.label}</span>
          <div className="adm-bar-track">
            <div className="adm-bar-fill" style={{ width: `${(r.views / max) * 100}%` }} />
          </div>
          <strong style={{ textAlign: "right" }}>{r.views}</strong>
        </div>
      ))}
    </div>
  );
}

function Pie({ data }: { data: { language: string; views: number }[] }) {
  const total = data.reduce((n, d) => n + d.views, 0);
  const R = 70;
  let angle = -Math.PI / 2;
  const slices = data
    .filter((d) => d.views > 0)
    .map((d) => {
      const a = (d.views / total) * Math.PI * 2;
      const start = angle;
      angle += a;
      return { ...d, start, end: angle, full: a >= Math.PI * 2 - 1e-9 };
    });
  // Rounded: server (Node) and browser can differ in the last float digits, which would break hydration.
  const pt = (a: number) =>
    `${(80 + R * Math.cos(a)).toFixed(2)} ${(80 + R * Math.sin(a)).toFixed(2)}`;
  return (
    <div className="adm-pie">
      <svg viewBox="0 0 160 160" width="180" height="180" role="img" aria-label="Views by language">
        {total === 0 && <circle cx="80" cy="80" r={R} fill="#e8ece6" />}
        {slices.map((s) =>
          s.full ? (
            <circle key={s.language} cx="80" cy="80" r={R} fill={LANG_COLOR[s.language]} />
          ) : (
            <path
              key={s.language}
              d={`M80 80 L${pt(s.start)} A${R} ${R} 0 ${s.end - s.start > Math.PI ? 1 : 0} 1 ${pt(s.end)} Z`}
              fill={LANG_COLOR[s.language]}
              stroke="#fff"
              strokeWidth="1.5"
            />
          ),
        )}
      </svg>
      <div className="adm-legend">
        {data.map((d) => (
          <span key={d.language}>
            <span className="adm-swatch" style={{ background: LANG_COLOR[d.language] }} />
            {LANG_NAME[d.language] ?? d.language}: <strong>{d.views}</strong>
            {total ? ` (${Math.round((d.views / total) * 100)}%)` : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Rank({ rows, mode }: { rows: AnalyticsRow[]; mode: "views" | "seconds" }) {
  return (
    <div className="adm-table-wrap">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Video</th>
            <th className="num">{mode === "views" ? "Views" : "Watch time"}</th>
            <th className="num">{mode === "views" ? "Watch time" : "Views"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="adm-empty">
                No data yet.
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={r.videoId}>
              <td>{i + 1}</td>
              <td>{r.label}</td>
              <td className="num">
                <strong>{mode === "views" ? r.views : fmtSeconds(r.watchedSeconds)}</strong>
              </td>
              <td className="num">{mode === "views" ? fmtSeconds(r.watchedSeconds) : r.views}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function VideoAnalytics({ initial }: { initial: AnalyticsSnapshot }) {
  const [snap, setSnap] = useState(initial);
  const [failed, setFailed] = useState(false);
  // Null until mounted: the server and the first client render must match (no clock in the markup).
  const [now, setNow] = useState<number | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const poll = async () => {
      if (busy.current || document.hidden) return; // don't poll a background tab
      busy.current = true;
      try {
        const res = await fetch("/api/admin/video-analytics", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        setSnap((await res.json()) as AnalyticsSnapshot);
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        busy.current = false;
      }
    };
    const id = setInterval(poll, POLL_MS);
    const onVisible = () => !document.hidden && void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const ago =
    now === null
      ? null
      : Math.max(0, Math.round((now - new Date(snap.generatedAt).getTime()) / 1000));
  const time = new Date(snap.generatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" });

  return (
    <>
      <p className="adm-sub" aria-live="off" data-testid="refreshed">
        Last updated <strong>{time} IST</strong>
        {ago === null ? "" : ` (${ago}s ago)`}. Refreshes automatically every {POLL_MS / 1000}{" "}
        seconds.
        {failed && (
          <span style={{ color: "var(--adm-warn)" }}>
            {" "}
            The last refresh failed; showing the previous data.
          </span>
        )}
      </p>
      <div className="adm-grid" style={{ marginBottom: 14 }}>
        <div className="adm-card">
          <h3>Total views</h3>
          <div className="adm-big">{snap.totalViews}</div>
        </div>
        <div className="adm-card">
          <h3>Total watch time</h3>
          <div className="adm-big">{fmtSeconds(snap.totalSeconds)}</div>
        </div>
      </div>
      <div className="adm-two">
        <section className="adm-card">
          <h3>Views per video (top 10)</h3>
          {snap.byViews.length ? (
            <BarChart rows={snap.byViews} />
          ) : (
            <p className="adm-empty">No views recorded yet.</p>
          )}
        </section>
        <section className="adm-card">
          <h3>Views by language</h3>
          <Pie
            data={["en", "hi", "pa"].map((l) => ({
              language: l,
              views: snap.languages.find((x) => x.language === l)?.views ?? 0,
            }))}
          />
        </section>
      </div>
      <div className="adm-two">
        <div>
          <h2>Most watched by view count</h2>
          <Rank rows={snap.byViews} mode="views" />
        </div>
        <div>
          <h2>Most watched by total seconds</h2>
          <Rank rows={snap.bySeconds} mode="seconds" />
        </div>
      </div>
    </>
  );
}
