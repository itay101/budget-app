-- CreateEnum
CREATE TYPE "PayeeRenameRuleKind" AS ENUM ('IS', 'CONTAINS', 'STARTS_WITH', 'ENDS_WITH');

-- AlterEnum
ALTER TYPE "AuditEntityType" ADD VALUE 'PAYEE_RENAME_RULE';

-- CreateTable
CREATE TABLE "PayeeRenameRule" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "payeeId" TEXT NOT NULL,
    "kind" "PayeeRenameRuleKind" NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayeeRenameRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayeeRenameRule_budgetId_idx" ON "PayeeRenameRule"("budgetId");

-- CreateIndex
CREATE INDEX "PayeeRenameRule_payeeId_idx" ON "PayeeRenameRule"("payeeId");

-- AddForeignKey
ALTER TABLE "PayeeRenameRule" ADD CONSTRAINT "PayeeRenameRule_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayeeRenameRule" ADD CONSTRAINT "PayeeRenameRule_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

