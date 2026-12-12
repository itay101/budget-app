-- #184 / ADR 0016: Expected Income, as effective-from-month rows on the
-- Budget like CategoryTarget (ADR 0011).

-- AlterEnum
ALTER TYPE "AuditEntityType" ADD VALUE 'EXPECTED_INCOME';

-- CreateTable
CREATE TABLE "ExpectedIncome" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "startMonth" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpectedIncome_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpectedIncome_budgetId_startMonth_key" ON "ExpectedIncome"("budgetId", "startMonth");

-- AddForeignKey
ALTER TABLE "ExpectedIncome" ADD CONSTRAINT "ExpectedIncome_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- New public tables ship with RLS on (precedent:
-- 20261027120000_enable_rls_on_public_tables). Prisma connects as the
-- table owner and bypasses RLS; this only closes the Supabase Data API.
ALTER TABLE public."ExpectedIncome" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE POLICY service_role_all ON public."ExpectedIncome"
      TO service_role USING (true) WITH CHECK (true);
  END IF;
END;
$$;
