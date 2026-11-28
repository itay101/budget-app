-- The shared preview database already has this enum value from the
-- credit-card payments branch (ADR 0010). Without it in the Prisma
-- client, categoryGroup.findMany() crashes on any budget that has that
-- system group ("Value 'CREDIT_CARD_PAYMENTS' not found in enum").
-- Idempotent: ADD VALUE IF NOT EXISTS is a no-op when already present.
ALTER TYPE "CategoryGroupSystemKind" ADD VALUE IF NOT EXISTS 'CREDIT_CARD_PAYMENTS';
