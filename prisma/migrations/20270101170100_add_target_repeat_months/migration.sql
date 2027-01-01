-- A custom target's months between due dates; null when it doesn't repeat (ADR 0049).
ALTER TABLE "CategoryTarget" ADD COLUMN "repeatMonths" INTEGER;
