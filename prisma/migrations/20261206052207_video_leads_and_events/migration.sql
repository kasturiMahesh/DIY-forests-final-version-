-- CreateEnum
CREATE TYPE "VideoEventType" AS ENUM ('START', 'PROGRESS', 'END');

-- CreateTable
CREATE TABLE "VideoLead" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "country" TEXT,
    "region" TEXT,

    CONSTRAINT "VideoLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoViewEvent" (
    "id" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "eventType" "VideoEventType" NOT NULL,
    "anonSessionId" TEXT NOT NULL,
    "watchedSeconds" INTEGER NOT NULL,
    "country" TEXT,
    "region" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoViewEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VideoLead_email_idx" ON "VideoLead"("email");

-- CreateIndex
CREATE INDEX "VideoLead_unlockedAt_idx" ON "VideoLead"("unlockedAt");

-- CreateIndex
CREATE INDEX "VideoViewEvent_videoId_idx" ON "VideoViewEvent"("videoId");

-- CreateIndex
CREATE INDEX "VideoViewEvent_createdAt_idx" ON "VideoViewEvent"("createdAt");

-- CreateIndex
CREATE INDEX "VideoViewEvent_videoId_eventType_idx" ON "VideoViewEvent"("videoId", "eventType");

-- Guard rails (the API validates too; these keep bad rows out whatever writes them).
ALTER TABLE "VideoLead" ADD CONSTRAINT "VideoLead_language_valid" CHECK ("language" IN ('en', 'hi', 'pa'));
ALTER TABLE "VideoViewEvent" ADD CONSTRAINT "VideoViewEvent_language_valid" CHECK ("language" IN ('en', 'hi', 'pa'));
ALTER TABLE "VideoViewEvent" ADD CONSTRAINT "VideoViewEvent_seconds_range" CHECK ("watchedSeconds" >= 0 AND "watchedSeconds" <= 600);
