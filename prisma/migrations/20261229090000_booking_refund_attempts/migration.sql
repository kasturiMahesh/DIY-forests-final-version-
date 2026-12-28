-- Every refund attempt gets its own row. Booking.razorpayRefundId moves into BookingRefund.

-- CreateTable
CREATE TABLE "BookingRefund" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "razorpayRefundId" TEXT,
    "amountMinor" INTEGER NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingRefund_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingRefund_amount_positive" CHECK ("amountMinor" > 0),
    CONSTRAINT "BookingRefund_status_attempt" CHECK ("status" IN ('PENDING', 'PROCESSED', 'FAILED')),
    CONSTRAINT "BookingRefund_failure_reason_length" CHECK ("failureReason" IS NULL OR char_length("failureReason") <= 2000)
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingRefund_razorpayRefundId_key" ON "BookingRefund"("razorpayRefundId");

-- CreateIndex
CREATE INDEX "BookingRefund_bookingId_createdAt_idx" ON "BookingRefund"("bookingId", "createdAt");

-- AddForeignKey
ALTER TABLE "BookingRefund" ADD CONSTRAINT "BookingRefund_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing refunds become one attempt each. The attempt id is the booking id, because that is the receipt those
-- refunds were sent with, so their webhooks still match by receipt.
INSERT INTO "BookingRefund" ("id", "bookingId", "razorpayRefundId", "amountMinor", "status", "createdAt", "updatedAt")
SELECT "id", "id", "razorpayRefundId", "refundAmountMinor", "refundStatus", COALESCE("cancelledAt", "updatedAt"), "updatedAt"
FROM "Booking"
WHERE "refundAmountMinor" > 0
  AND "refundStatus" IN ('PENDING', 'PROCESSED', 'FAILED')
  AND ("razorpayRefundId" IS NOT NULL OR "refundStatus" <> 'FAILED');

-- DropIndex
DROP INDEX "Booking_razorpayRefundId_key";

-- AlterTable
ALTER TABLE "Booking" DROP COLUMN "razorpayRefundId";
