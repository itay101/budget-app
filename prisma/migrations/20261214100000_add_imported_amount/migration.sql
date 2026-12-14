-- #272 / ADR 0019: keep the file's amount on imported rows.
ALTER TABLE "Transaction" ADD COLUMN "importedAmount" INTEGER;
