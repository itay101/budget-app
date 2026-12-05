-- #245: transaction flags (six fixed colors) and optional per-Budget
-- color names. Presentational only: nothing in the budget math reads them.

-- CreateEnum
CREATE TYPE "FlagColor" AS ENUM ('RED', 'ORANGE', 'YELLOW', 'GREEN', 'BLUE', 'PURPLE');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "flag" "FlagColor";

-- CreateTable
CREATE TABLE "BudgetFlagName" (
    "budgetId" TEXT NOT NULL,
    "color" "FlagColor" NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetFlagName_pkey" PRIMARY KEY ("budgetId","color")
);

-- AddForeignKey
ALTER TABLE "BudgetFlagName" ADD CONSTRAINT "BudgetFlagName_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- New public tables ship with RLS on (precedent:
-- 20261027120000_enable_rls_on_public_tables). Prisma connects as the
-- table owner and bypasses RLS; this only closes the Supabase Data API.
ALTER TABLE public."BudgetFlagName" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE POLICY service_role_all ON public."BudgetFlagName"
      TO service_role USING (true) WITH CHECK (true);
  END IF;
END;
$$;
