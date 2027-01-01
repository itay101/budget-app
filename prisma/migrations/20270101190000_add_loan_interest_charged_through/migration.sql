-- The last month whose interest was added to a loan (ADR 0051).
ALTER TABLE "Account" ADD COLUMN "interestChargedThrough" TIMESTAMP(3);
