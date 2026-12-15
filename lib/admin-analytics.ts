// One snapshot used by both the analytics page (first paint) and its polling API route.
import { videoLabel } from "./admin-format";
import { getLanguageStats, getVideoStats, type LanguageStat } from "./video-stats";

export interface AnalyticsRow {
  videoId: string;
  label: string;
  language: string;
  views: number;
  uniqueViewers: number;
  watchedSeconds: number;
}

export interface AnalyticsSnapshot {
  generatedAt: string;
  totalViews: number;
  totalSeconds: number;
  byViews: AnalyticsRow[];
  bySeconds: AnalyticsRow[];
  languages: LanguageStat[];
}

export async function getAnalyticsSnapshot(): Promise<AnalyticsSnapshot> {
  const [videos, languages] = await Promise.all([
    getVideoStats({ limit: 200 }),
    getLanguageStats(),
  ]);
  const rows: AnalyticsRow[] = videos.map((v) => ({
    videoId: v.videoId,
    label: videoLabel(v.videoId, v.title, v.language),
    language: v.language,
    views: v.views,
    uniqueViewers: v.uniqueViewers,
    watchedSeconds: v.watchedSeconds,
  }));
  return {
    generatedAt: new Date().toISOString(),
    totalViews: rows.reduce((n, r) => n + r.views, 0),
    totalSeconds: rows.reduce((n, r) => n + r.watchedSeconds, 0),
    byViews: [...rows]
      .sort((a, b) => b.views - a.views || b.watchedSeconds - a.watchedSeconds)
      .slice(0, 10),
    bySeconds: [...rows]
      .sort((a, b) => b.watchedSeconds - a.watchedSeconds || b.views - a.views)
      .slice(0, 10),
    languages,
  };
}
