-- ADR 0046: the built-in Credit Card Interest group and category. The values
-- are added in their own migration, since Postgres can't use a new enum value
-- in the transaction that adds it; the backfill follows.
ALTER TYPE "CategoryGroupSystemKind" ADD VALUE 'CREDIT_CARD_INTEREST';
ALTER TYPE "CategorySystemKind" ADD VALUE 'CREDIT_CARD_INTEREST';
