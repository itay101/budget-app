-- #243 / ADR 0015: Scheduled Transactions. A separate table, so no
-- balance, Available or Ready to Assign query sees a schedule until an
-- occurrence is entered as an ordinary Transaction.

-- CreateEnum
CREATE TYPE "ScheduleFrequency" AS ENUM ('ONCE', 'DAILY', 'WEEKLY', 'EVERY_OTHER_WEEK', 'TWICE_A_MONTH', 'EVERY_FOUR_WEEKS', 'MONTHLY', 'EVERY_OTHER_MONTH', 'EVERY_THREE_MONTHS', 'EVERY_FOUR_MONTHS', 'TWICE_A_YEAR', 'YEARLY', 'EVERY_OTHER_YEAR');

-- AlterEnum
ALTER TYPE "AuditEntityType" ADD VALUE 'SCHEDULED_TRANSACTION';

-- CreateTable
CREATE TABLE "ScheduledTransaction" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "transferAccountId" TEXT,
    "payeeId" TEXT,
    "categoryId" TEXT,
    "amount" INTEGER NOT NULL,
    "memo" TEXT,
    "frequency" "ScheduleFrequency" NOT NULL,
    "anchorDate" TIMESTAMP(3) NOT NULL,
    "nextDate" TIMESTAMP(3) NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduledTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScheduledTransaction_budgetId_nextDate_idx" ON "ScheduledTransaction"("budgetId", "nextDate");

-- CreateIndex
CREATE INDEX "ScheduledTransaction_accountId_idx" ON "ScheduledTransaction"("accountId");

-- CreateIndex
CREATE INDEX "ScheduledTransaction_transferAccountId_idx" ON "ScheduledTransaction"("transferAccountId");

-- CreateIndex
CREATE INDEX "ScheduledTransaction_categoryId_idx" ON "ScheduledTransaction"("categoryId");

-- AddForeignKey
ALTER TABLE "ScheduledTransaction" ADD CONSTRAINT "ScheduledTransaction_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledTransaction" ADD CONSTRAINT "ScheduledTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledTransaction" ADD CONSTRAINT "ScheduledTransaction_transferAccountId_fkey" FOREIGN KEY ("transferAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledTransaction" ADD CONSTRAINT "ScheduledTransaction_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledTransaction" ADD CONSTRAINT "ScheduledTransaction_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledTransaction" ADD CONSTRAINT "ScheduledTransaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- New public tables ship with RLS on (precedent:
-- 20261027120000_enable_rls_on_public_tables). Prisma connects as the
-- table owner and bypasses RLS; this only closes the Supabase Data API.
ALTER TABLE public."ScheduledTransaction" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE POLICY service_role_all ON public."ScheduledTransaction"
      TO service_role USING (true) WITH CHECK (true);
  END IF;
END;
$$;
