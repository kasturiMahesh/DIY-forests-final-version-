-- Country-code based pricing: INR (+91, GST) or flat USD (no GST). Hand-written so existing data is kept
-- (renames, not drop/add) and the CHECK constraint + immutability trigger are rebuilt on the new columns.

CREATE TYPE "Currency" AS ENUM ('INR', 'USD');

-- Session: independent flat international price (US cents).
ALTER TABLE "WebinarSession" ADD COLUMN "priceUsdCents" INTEGER NOT NULL DEFAULT 999;
ALTER TABLE "WebinarSession" ALTER COLUMN "priceUsdCents" DROP DEFAULT;
ALTER TABLE "WebinarSession" ADD CONSTRAINT "WebinarSession_price_usd_nonneg" CHECK ("priceUsdCents" >= 0);

-- Booking: generalise the snapshot columns to minor units + currency.
DROP TRIGGER "Booking_snapshot_immutable_trg" ON "Booking";
DROP FUNCTION "booking_snapshot_immutable"();
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_snapshot_consistent";

ALTER TABLE "Booking" RENAME COLUMN "priceSnapshotPaise" TO "baseAmountMinor";
ALTER TABLE "Booking" RENAME COLUMN "gstSnapshotPaise" TO "gstAmountMinor";
ALTER TABLE "Booking" RENAME COLUMN "totalSnapshotPaise" TO "totalAmountMinor";
-- Every booking that exists before this migration was priced in INR.
ALTER TABLE "Booking" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'INR';
ALTER TABLE "Booking" ALTER COLUMN "currency" DROP DEFAULT;

-- total = base + gst holds for both currencies (gst is 0 for USD).
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_snapshot_consistent"
  CHECK ("baseAmountMinor" >= 0 AND "gstAmountMinor" >= 0
         AND "totalAmountMinor" = "baseAmountMinor" + "gstAmountMinor");
-- International bookings carry no GST.
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_usd_no_gst"
  CHECK ("currency" <> 'USD' OR "gstAmountMinor" = 0);

CREATE FUNCTION "booking_snapshot_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."currency" IS DISTINCT FROM OLD."currency"
     OR NEW."baseAmountMinor" IS DISTINCT FROM OLD."baseAmountMinor"
     OR NEW."gstAmountMinor" IS DISTINCT FROM OLD."gstAmountMinor"
     OR NEW."totalAmountMinor" IS DISTINCT FROM OLD."totalAmountMinor" THEN
    RAISE EXCEPTION 'Booking currency and price snapshot are immutable (booking %)', OLD."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Booking_snapshot_immutable_trg"
  BEFORE UPDATE ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION "booking_snapshot_immutable"();
