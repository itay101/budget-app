-- ADR 0007 / #223: Transfers are paired Transaction rows linked by a
-- nullable unique self-FK. payeeId stays null; the UI labels each row
-- "Transfer: <other account>" from the link.
ALTER TABLE "Transaction" ADD COLUMN "transferTransactionId" TEXT;

CREATE UNIQUE INDEX "Transaction_transferTransactionId_key" ON "Transaction"("transferTransactionId");

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_transferTransactionId_fkey" FOREIGN KEY ("transferTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
