-- Getting started progress (#332): when each step was first done, saved so
-- the checklist's ticks persist and never go back.
ALTER TABLE "Budget" ADD COLUMN "gettingStartedAccountAt" TIMESTAMP(3);
ALTER TABLE "Budget" ADD COLUMN "gettingStartedAssignedAt" TIMESTAMP(3);
