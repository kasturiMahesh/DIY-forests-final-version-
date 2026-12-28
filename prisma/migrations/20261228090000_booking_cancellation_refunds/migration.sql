-- Booking cancellation and refunds. Hand-checked: additive only (nullable columns, no data change). The price
-- snapshot trigger "Booking_snapshot_immutable_trg" is NOT touched: it only guards currency/base/gst/total, and
-- these new columns are deliberately outside the snapshot.

CREATE TYPE "RefundStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING', 'PROCESSED', 'FAILED');

ALTER TABLE "Booking" ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelReason" TEXT,
ADD COLUMN "refundPercent" INTEGER,
ADD COLUMN "refundAmountMinor" INTEGER,
ADD COLUMN "refundStatus" "RefundStatus",
ADD COLUMN "razorpayRefundId" TEXT;

CREATE UNIQUE INDEX "Booking_razorpayRefundId_key" ON "Booking"("razorpayRefundId");

-- A refund can never exceed what was paid (and is never negative).
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_refund_amount_range"
  CHECK ("refundAmountMinor" IS NULL OR ("refundAmountMinor" >= 0 AND "refundAmountMinor" <= "totalAmountMinor"));
-- Only the three policy tiers exist.
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_refund_percent_tier"
  CHECK ("refundPercent" IS NULL OR "refundPercent" IN (0, 50, 100));
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_cancel_reason_length"
  CHECK ("cancelReason" IS NULL OR char_length("cancelReason") <= 500);
