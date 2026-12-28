-- Emails that could not be sent (lib/email.ts). Never the body.
-- CreateTable
CREATE TABLE "EmailFailure" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "transport" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "error" TEXT NOT NULL,
    "bookingId" TEXT,
    "supportRequestId" TEXT,
    "userId" TEXT,

    CONSTRAINT "EmailFailure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailFailure_createdAt_idx" ON "EmailFailure"("createdAt");

-- CreateIndex
CREATE INDEX "EmailFailure_bookingId_idx" ON "EmailFailure"("bookingId");

