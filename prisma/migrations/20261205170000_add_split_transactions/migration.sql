-- #244 / ADR 0016: a split's lines are Transaction rows pointing at their
-- parent. Deleting the parent deletes its lines.

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "parentTransactionId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_parentTransactionId_idx" ON "Transaction"("parentTransactionId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_parentTransactionId_fkey" FOREIGN KEY ("parentTransactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ADR 0016: when a cascade deletes a Transfer row whose twin is a split
-- line, the trigger from 20261128120000 deletes the line and takes its
-- amount off the line's account balance. A line doesn't move the balance
-- by itself, so the parent's amount drops by the same amount, keeping
-- "lines sum to the parent" and "balance sums top-level rows" both true.
-- App-level deletes clear both links first, so they never reach this.
CREATE OR REPLACE FUNCTION delete_transfer_counterpart()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  counterpart RECORD;
BEGIN
  DELETE FROM "Transaction"
  WHERE id <> OLD.id
    AND (id = OLD."transferTransactionId" OR "transferTransactionId" = OLD.id)
  RETURNING id, "accountId", amount, "parentTransactionId" INTO counterpart;

  IF counterpart.id IS NOT NULL THEN
    UPDATE "Account"
    SET balance = balance - counterpart.amount
    WHERE id = counterpart."accountId";

    IF counterpart."parentTransactionId" IS NOT NULL THEN
      UPDATE "Transaction"
      SET amount = amount - counterpart.amount
      WHERE id = counterpart."parentTransactionId";
    END IF;
  END IF;

  RETURN NULL;
END;
$$;
