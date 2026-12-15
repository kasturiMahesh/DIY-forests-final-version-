// Coarse IP geolocation (country + region only) from a local MaxMind GeoLite2 City database.
//
//   Expected file:  data/GeoLite2-City.mmdb   (relative to the project root; override with GEOIP_DB_PATH)
//   It is a binary download from your MaxMind account and is gitignored: never commit it.
//
// Read server-side only, from the request's IP at the moment of the API call. Never a browser permission
// prompt, nothing client-side. If the file is missing or unreadable every lookup returns null and nothing
// else is affected (unlocking and playback never wait on geolocation).
import { existsSync } from "node:fs";
import path from "node:path";
import { isIP } from "node:net";
import { open, type CityResponse, type Reader } from "maxmind";

export interface CoarseLocation {
  /** ISO 3166-1 alpha-2, e.g. "IN". */
  country: string | null;
  /** First-level subdivision (state/province) English name, e.g. "Telangana". */
  region: string | null;
}

export const GEOIP_DEFAULT_PATH = path.join("data", "GeoLite2-City.mmdb");
const dbPath = () => path.resolve(process.env.GEOIP_DB_PATH || GEOIP_DEFAULT_PATH);

let reader: Reader<CityResponse> | null = null;
let loadedFrom = "";
let lastCheck = 0;
let opening: Promise<void> | null = null;
const RECHECK_MS = 60_000;

/** Opens the database lazily; while it is absent, re-checks at most once a minute so dropping the file in
 * works without a restart. */
async function getReader(): Promise<Reader<CityResponse> | null> {
  const file = dbPath();
  if (reader && loadedFrom === file) return reader;
  const now = Date.now();
  if (now - lastCheck < RECHECK_MS && !opening) return null;
  if (!opening) {
    lastCheck = now;
    opening = (async () => {
      try {
        if (existsSync(file)) {
          reader = await open<CityResponse>(file);
          loadedFrom = file;
        }
      } catch (err) {
        console.warn("[geo] could not open the GeoIP database; location stays null:", err);
        reader = null;
      } finally {
        opening = null;
      }
    })();
  }
  await opening;
  return reader;
}

/** Maps a MaxMind city record to our shape (exported for tests). */
export function toCoarseLocation(r: CityResponse | null): CoarseLocation | null {
  if (!r) return null;
  const country = r.country?.iso_code ?? r.registered_country?.iso_code ?? null;
  const region = r.subdivisions?.[0]?.names?.en ?? null;
  return country || region ? { country, region } : null;
}

export async function getCoarseLocation(
  ipAddress: string | null | undefined,
): Promise<CoarseLocation | null> {
  try {
    if (!ipAddress || !isIP(ipAddress)) return null;
    const r = await getReader();
    if (!r) return null;
    return toCoarseLocation(r.get(ipAddress));
  } catch {
    return null; // geolocation must never break a request
  }
}
