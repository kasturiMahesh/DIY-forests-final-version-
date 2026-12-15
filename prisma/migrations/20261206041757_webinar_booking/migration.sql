-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('UPCOMING', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "WebinarSession" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'UPCOMING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebinarSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "webinarSessionId" TEXT NOT NULL,
    "priceSnapshotPaise" INTEGER NOT NULL,
    "gstSnapshotPaise" INTEGER NOT NULL,
    "totalSnapshotPaise" INTEGER NOT NULL,
    "phone" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "flaggedForReview" BOOLEAN NOT NULL DEFAULT false,
    "flagReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentWebhookEvent" (
    "id" TEXT NOT NULL,
    "razorpayEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Booking_razorpayOrderId_key" ON "Booking"("razorpayOrderId");

-- CreateIndex
CREATE INDEX "Booking_webinarSessionId_status_createdAt_idx" ON "Booking"("webinarSessionId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_userId_idx" ON "Booking"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookEvent_razorpayEventId_key" ON "PaymentWebhookEvent"("razorpayEventId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_webinarSessionId_fkey" FOREIGN KEY ("webinarSessionId") REFERENCES "WebinarSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------------
-- Hand-written safety net (Prisma cannot express these in schema.prisma)
-- ---------------------------------------------------------------------------------------------------

-- Sanity checks on money and capacity.
ALTER TABLE "WebinarSession" ADD CONSTRAINT "WebinarSession_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "WebinarSession" ADD CONSTRAINT "WebinarSession_price_nonneg" CHECK ("pricePaise" >= 0);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_snapshot_consistent"
  CHECK ("priceSnapshotPaise" >= 0 AND "gstSnapshotPaise" >= 0
         AND "totalSnapshotPaise" = "priceSnapshotPaise" + "gstSnapshotPaise");

-- A user can hold at most ONE confirmed booking per session (database-level backstop; the booking
-- service also enforces one active booking per user per session inside its locked transaction).
CREATE UNIQUE INDEX "Booking_one_confirmed_per_user_session"
  ON "Booking" ("userId", "webinarSessionId") WHERE "status" = 'CONFIRMED';

-- The price snapshot is immutable: any UPDATE that changes it is rejected.
CREATE FUNCTION "booking_snapshot_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."priceSnapshotPaise" IS DISTINCT FROM OLD."priceSnapshotPaise"
     OR NEW."gstSnapshotPaise" IS DISTINCT FROM OLD."gstSnapshotPaise"
     OR NEW."totalSnapshotPaise" IS DISTINCT FROM OLD."totalSnapshotPaise" THEN
    RAISE EXCEPTION 'Booking price snapshot is immutable (booking %)', OLD."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Booking_snapshot_immutable_trg"
  BEFORE UPDATE ON "Booking"
  FOR EACH ROW EXECUTE FUNCTION "booking_snapshot_immutable"();
