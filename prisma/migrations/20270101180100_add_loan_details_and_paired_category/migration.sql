-- A loan account's rate, monthly minimum and escrow, and its paired category (ADR 0050).
ALTER TABLE "Account" ADD COLUMN "interestRate" INTEGER;
ALTER TABLE "Account" ADD COLUMN "minimumPayment" INTEGER;
ALTER TABLE "Account" ADD COLUMN "escrow" INTEGER;

ALTER TABLE "Category" ADD COLUMN "loanForAccountId" TEXT;
CREATE UNIQUE INDEX "Category_loanForAccountId_key" ON "Category"("loanForAccountId");
ALTER TABLE "Category" ADD CONSTRAINT "Category_loanForAccountId_fkey" FOREIGN KEY ("loanForAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
