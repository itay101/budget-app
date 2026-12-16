-- #272 / ADR 0019: imported rows keep the file's values (for Unmatch and
-- the re-import duplicate check) and a matched row records when it matched.

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "importedDate" TIMESTAMP(3),
ADD COLUMN     "importedMemo" TEXT,
ADD COLUMN     "importedPayeeName" TEXT,
ADD COLUMN     "matchedAt" TIMESTAMP(3);
