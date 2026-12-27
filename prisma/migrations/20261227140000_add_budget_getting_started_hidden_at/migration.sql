-- The Getting started checklist (#332). Every Budget that exists now, and
-- every Budget made later except a first Budget from the language and
-- currency question, starts hidden: the default fills existing rows too.
ALTER TABLE "Budget" ADD COLUMN "gettingStartedHiddenAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
