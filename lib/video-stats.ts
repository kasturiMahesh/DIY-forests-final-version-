// Watch analytics for the admin dashboard (Phase B4 reads this). Plain aggregate queries over VideoViewEvent.
//   views            = START pings (one per play)
//   uniqueViewers    = distinct anonymous browsers that started the video
//   watchedSeconds   = sum of the per-ping playing time
import { Prisma } from "@prisma/client";
import type { LanguageCode } from "./types";
import { prisma } from "./prisma";
import { titleOfVideo } from "./video-catalog";

export type VideoStatsOrder = "views" | "watchedSeconds";

export interface VideoStat {
  videoId: string;
  title: string | null;
  language: LanguageCode;
  views: number;
  uniqueViewers: number;
  watchedSeconds: number;
}

export interface VideoStatsOptions {
  /** Only this language. */
  language?: LanguageCode;
  /** Only events at or after this time. */
  since?: Date;
  /** "Most watched" ordering. Default: views, then watched seconds. */
  orderBy?: VideoStatsOrder;
  limit?: number;
}

const where = (o: VideoStatsOptions) =>
  Prisma.sql`WHERE TRUE
    ${o.language ? Prisma.sql`AND "language" = ${o.language}` : Prisma.empty}
    ${o.since ? Prisma.sql`AND "createdAt" >= ${o.since}` : Prisma.empty}`;

/** Per video, most watched first. */
export async function getVideoStats(options: VideoStatsOptions = {}): Promise<VideoStat[]> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), 500);
  const order =
    options.orderBy === "watchedSeconds"
      ? Prisma.sql`"watchedSeconds" DESC, "views" DESC`
      : Prisma.sql`"views" DESC, "watchedSeconds" DESC`;
  const rows = await prisma.$queryRaw<
    {
      videoId: string;
      language: string;
      views: bigint;
      uniqueViewers: bigint;
      watchedSeconds: bigint;
    }[]
  >(Prisma.sql`
    SELECT "videoId", "language",
           COUNT(*) FILTER (WHERE "eventType" = 'START') AS "views",
           COUNT(DISTINCT "anonSessionId") FILTER (WHERE "eventType" = 'START') AS "uniqueViewers",
           COALESCE(SUM("watchedSeconds"), 0) AS "watchedSeconds"
    FROM "VideoViewEvent" ${where(options)}
    GROUP BY "videoId", "language"
    ORDER BY ${order}, "videoId" ASC
    LIMIT ${limit}`);
  return rows.map((r) => ({
    videoId: r.videoId,
    title: titleOfVideo(r.videoId),
    language: r.language as LanguageCode,
    views: Number(r.views),
    uniqueViewers: Number(r.uniqueViewers),
    watchedSeconds: Number(r.watchedSeconds),
  }));
}

export interface LanguageStat {
  language: LanguageCode;
  views: number;
  uniqueViewers: number;
  watchedSeconds: number;
}

/** Per language totals. */
export async function getLanguageStats(
  options: Pick<VideoStatsOptions, "since"> = {},
): Promise<LanguageStat[]> {
  const rows = await prisma.$queryRaw<
    { language: string; views: bigint; uniqueViewers: bigint; watchedSeconds: bigint }[]
  >(Prisma.sql`
    SELECT "language",
           COUNT(*) FILTER (WHERE "eventType" = 'START') AS "views",
           COUNT(DISTINCT "anonSessionId") FILTER (WHERE "eventType" = 'START') AS "uniqueViewers",
           COALESCE(SUM("watchedSeconds"), 0) AS "watchedSeconds"
    FROM "VideoViewEvent" ${where(options)}
    GROUP BY "language"
    ORDER BY "views" DESC, "watchedSeconds" DESC`);
  return rows.map((r) => ({
    language: r.language as LanguageCode,
    views: Number(r.views),
    uniqueViewers: Number(r.uniqueViewers),
    watchedSeconds: Number(r.watchedSeconds),
  }));
}
