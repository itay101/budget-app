-- When the App Admin started a User over from the Manage page (#362, ADR 0037).
-- AlterTable
ALTER TABLE "User" ADD COLUMN "startOverAt" TIMESTAMP(3);
