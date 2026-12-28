-- Shared, restart-proof rate-limit counters (fixed windows). See lib/rate-limit.ts.

-- CreateTable
CREATE TABLE "RateLimitCounter" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitCounter_pkey" PRIMARY KEY ("key","windowStart"),
    CONSTRAINT "RateLimitCounter_count_positive" CHECK ("count" >= 1),
    CONSTRAINT "RateLimitCounter_key_length" CHECK (char_length("key") <= 600)
);

-- CreateIndex
CREATE INDEX "RateLimitCounter_expiresAt_idx" ON "RateLimitCounter"("expiresAt");
