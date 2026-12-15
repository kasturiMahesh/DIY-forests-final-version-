// The set of videos the API accepts, built from lib/mock-data.ts (the single source of chapter ids), plus
// the /webinar trailer. The server derives a video's language from this, never from what the client claims.
import type { LanguageCode } from "./types";
import { VIDEO_LIBRARY } from "./mock-data";

/** The /webinar page's own gated trailer (see components/webinar/WebinarTrailer.tsx). */
export const TRAILER_VIDEO_ID = "video-1";

const LANGUAGE_BY_VIDEO = new Map<string, LanguageCode>([[TRAILER_VIDEO_ID, "en"]]);
const TITLE_BY_VIDEO = new Map<string, string>([
  [TRAILER_VIDEO_ID, "Trailer | Forest Creation Tutorials | English"],
]);
for (const [lang, videos] of Object.entries(VIDEO_LIBRARY) as [
  LanguageCode,
  typeof VIDEO_LIBRARY.en,
][]) {
  for (const v of videos) {
    LANGUAGE_BY_VIDEO.set(v.id, lang);
    TITLE_BY_VIDEO.set(v.id, v.title);
  }
}

export const languageOfVideo = (videoId: string): LanguageCode | null =>
  LANGUAGE_BY_VIDEO.get(videoId) ?? null;
export const titleOfVideo = (videoId: string): string | null => TITLE_BY_VIDEO.get(videoId) ?? null;
