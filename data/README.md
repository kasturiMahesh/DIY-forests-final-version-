# data/

Local, non-committed data files.

## GeoLite2-City.mmdb (optional)

Coarse IP geolocation (country + region) for video leads and watch events (`lib/geo.ts`).

1. Create a free MaxMind account and download **GeoLite2 City** (the `.mmdb`, not the CSV).
2. Save it exactly as `data/GeoLite2-City.mmdb` (or point `GEOIP_DB_PATH` at it).
3. That is all. The file is picked up within a minute, no restart needed.

The file is binary and gitignored (`/data/*.mmdb`): never commit it. Without it, `country` and `region`
are stored as `NULL` and nothing else changes. MaxMind's GeoLite2 licence requires attribution and
periodic database updates.
