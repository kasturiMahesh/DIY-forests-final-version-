-- When the password step of a user's last sign-in succeeded (npm run admin:list shows it for admins).
-- AlterTable
ALTER TABLE "User" ADD COLUMN "lastSignInAt" TIMESTAMP(3);
