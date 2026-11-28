-- ADR 0007 / #223: Transfers are paired Transaction rows linked by a
-- nullable unique self-FK. payeeId stays null; the UI labels each row
-- "Transfer: <other account>" from the link.
--
-- The foreign key is DEFERRABLE so a Budget/Account cascade can delete both
-- sides in one statement; an immediate check would reject the first side
-- while the other still referenced it.
--
-- Statements are idempotent so a preview database that already received
-- the column from an earlier transfers branch (different migration name)
-- can still apply this migration cleanly after a failed prior attempt is
-- marked rolled back.

ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "transferTransactionId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Transaction_transferTransactionId_key"
  ON "Transaction"("transferTransactionId");

ALTER TABLE "Transaction" DROP CONSTRAINT IF EXISTS "Transaction_transferTransactionId_fkey";

ALTER TABLE "Transaction"
  ADD CONSTRAINT "Transaction_transferTransactionId_fkey"
  FOREIGN KEY ("transferTransactionId") REFERENCES "Transaction"("id")
  ON DELETE NO ACTION ON UPDATE CASCADE
  DEFERRABLE INITIALLY DEFERRED;

-- Deleting one side deletes the other, including when a cascade reaches
-- only one of the rows. Runs AFTER DELETE so it never touches the row
-- being deleted (a BEFORE trigger that cleared the link failed with
-- "tuple to be deleted was already modified"). App-level deletes null
-- both links first, so this trigger leaves those alone and the action
-- can write an audit entry per row. It also corrects the counterpart
-- account's cached balance when a cascade would otherwise leave it stale.

DROP TRIGGER IF EXISTS "Transaction_delete_transfer_counterpart" ON "Transaction";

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
  RETURNING id, "accountId", amount INTO counterpart;

  IF counterpart.id IS NOT NULL THEN
    UPDATE "Account"
    SET balance = balance - counterpart.amount
    WHERE id = counterpart."accountId";
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER "Transaction_delete_transfer_counterpart"
AFTER DELETE ON "Transaction"
FOR EACH ROW
EXECUTE PROCEDURE delete_transfer_counterpart();
