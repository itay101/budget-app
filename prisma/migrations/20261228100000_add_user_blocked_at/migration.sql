-- When the App Admin blocked a User from the Manage page (#360, ADR 0035).
-- AlterTable
ALTER TABLE "User" ADD COLUMN "blockedAt" TIMESTAMP(3);
