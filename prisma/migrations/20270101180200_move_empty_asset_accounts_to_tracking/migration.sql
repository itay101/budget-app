-- ADR 0050: an Asset (OTHER) account is a tracking account, like YNAB's.
-- Existing on-budget Asset accounts move off budget only when nothing in
-- the plan can change: every transaction is zero, none is a transfer, and
-- no scheduled transaction touches the account. Their zero rows lose their
-- category, as any off-budget row has none. Accounts with money stay as
-- they are.
WITH movable AS (
  SELECT a."id"
  FROM "Account" a
  WHERE a."type" = 'OTHER'
    AND a."onBudget" = true
    AND NOT EXISTS (
      SELECT 1 FROM "Transaction" t
      WHERE t."accountId" = a."id"
        AND (t."amount" <> 0 OR t."transferTransactionId" IS NOT NULL)
    )
    AND NOT EXISTS (
      SELECT 1 FROM "ScheduledTransaction" s
      WHERE s."accountId" = a."id" OR s."transferAccountId" = a."id"
    )
),
cleared AS (
  UPDATE "Transaction" SET "categoryId" = NULL
  WHERE "accountId" IN (SELECT "id" FROM movable)
)
UPDATE "Account" SET "onBudget" = false
WHERE "id" IN (SELECT "id" FROM movable);
