-- Data step (ADR 0046). Idempotent: a budget that already has its
-- CREDIT_CARD_INTEREST group is skipped. Every Budget gets one system
-- "Credit Card Interest" group holding its one "Credit Card Interest"
-- category. New budgets get the same from seedSystemCategories
-- (src/lib/systemCategories.ts). Nothing is re-categorized.
DO $$
DECLARE
  b RECORD;
  group_id TEXT;
BEGIN
  FOR b IN
    SELECT id FROM "Budget" bu
    WHERE NOT EXISTS (
      SELECT 1 FROM "CategoryGroup" g
      WHERE g."budgetId" = bu.id AND g."systemKind" = 'CREDIT_CARD_INTEREST'
    )
  LOOP
    group_id := 'mig_' || substr(md5(random()::text || clock_timestamp()::text || b.id), 1, 20);
    INSERT INTO "CategoryGroup" (id, "budgetId", name, "sortOrder", "systemKind")
    VALUES (group_id, b.id, 'Credit Card Interest', 100000, 'CREDIT_CARD_INTEREST');

    INSERT INTO "Category" (id, "categoryGroupId", name, "sortOrder", hidden, "systemKind")
    VALUES (
      'mig_' || substr(md5(random()::text || clock_timestamp()::text || group_id), 1, 20),
      group_id,
      'Credit Card Interest',
      0,
      false,
      'CREDIT_CARD_INTEREST'
    );
  END LOOP;
END $$;
