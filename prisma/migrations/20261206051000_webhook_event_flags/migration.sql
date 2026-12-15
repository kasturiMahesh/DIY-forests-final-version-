-- AlterTable
ALTER TABLE "PaymentWebhookEvent" ADD COLUMN     "bookingId" TEXT,
ADD COLUMN     "flagReason" TEXT,
ADD COLUMN     "flaggedForReview" BOOLEAN NOT NULL DEFAULT false;
