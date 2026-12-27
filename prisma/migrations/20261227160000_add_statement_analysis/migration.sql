-- The Statement Tool's saved analysis (ADR 0032): one row per Budget with
-- the derived figures only (payee names, groups, totals by month, goals).
-- CreateTable
CREATE TABLE "StatementAnalysis" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatementAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StatementAnalysis_budgetId_key" ON "StatementAnalysis"("budgetId");

-- AddForeignKey
ALTER TABLE "StatementAnalysis" ADD CONSTRAINT "StatementAnalysis_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Same RLS block as every other public table (20261219080000): Prisma
-- connects as the table owner and bypasses RLS; this keeps the Data API out.
ALTER TABLE public."StatementAnalysis" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'StatementAnalysis' AND policyname = 'service_role_all'
    ) THEN
      CREATE POLICY service_role_all ON public."StatementAnalysis"
        TO service_role USING (true) WITH CHECK (true);
    END IF;
  END IF;
END;
$$;
