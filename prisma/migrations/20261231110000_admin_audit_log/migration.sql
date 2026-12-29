-- Admin audit log: what admins did and when (Admin -> Activity). Append-only; never a secret or a code.
-- CreateEnum
CREATE TYPE "AdminAction" AS ENUM ('SIGN_IN', 'TWO_FACTOR_SETUP', 'TWO_FACTOR_RESET', 'ADMIN_REMOVED', 'REFUND_RETRY', 'SESSION_CREATE', 'SESSION_UPDATE', 'SESSION_STATUS', 'SESSION_CANCEL_REFUND_ALL', 'SUPPORT_STATUS', 'BOOKING_REVIEWED', 'EVENT_REVIEWED');

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorEmail" TEXT NOT NULL,
    "action" "AdminAction" NOT NULL,
    "bookingId" TEXT,
    "webinarSessionId" TEXT,
    "supportRequestId" TEXT,
    "detail" TEXT,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "AdminAuditLog" ADD CONSTRAINT "AdminAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

