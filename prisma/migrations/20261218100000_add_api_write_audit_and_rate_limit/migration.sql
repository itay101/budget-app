-- AlterTable
ALTER TABLE "AuditEntry" ADD COLUMN     "apiClientName" TEXT;

-- CreateTable
CREATE TABLE "ApiRequestWindow" (
    "grantId" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ApiRequestWindow_pkey" PRIMARY KEY ("grantId","windowStart")
);

-- AddForeignKey
ALTER TABLE "ApiRequestWindow" ADD CONSTRAINT "ApiRequestWindow_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "ApiGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

