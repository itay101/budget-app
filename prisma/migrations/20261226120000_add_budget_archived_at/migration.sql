-- Fresh Start (ADR 0029): a Budget archived by a Fresh Start keeps its
-- data but gives up its currency, so the new Budget it was copied into can
-- use the same one.

-- AlterTable
ALTER TABLE "Budget" ADD COLUMN "archivedAt" TIMESTAMP(3);

-- The per-owner currency rule now covers only Budgets that are neither
-- deleted nor archived.

-- DropIndex
DROP INDEX "Budget_ownerId_currency_active_key";

-- CreateIndex
CREATE UNIQUE INDEX "Budget_ownerId_currency_active_key" ON "Budget"("ownerId", "currency") WHERE "deleted" = false AND "archivedAt" IS NULL;
