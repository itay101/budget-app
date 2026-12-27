# The Statement Tool sends payee names to the app's AI to sort spending

The Statement Tool (#343, plan #336) sorts what was spent over the
statements' months into **Spending Groups** (Groceries, Eating out, Bills &
utilities, …), so the next slice (#344) can suggest categories and targets.
The owner picked **AI on payee names**, run on **the app's own AI**: "both
gemini and grok are my private accounts, it shouldn't use my account".

This goes a step beyond
[ADR 0014](0014-import-column-detection-uses-ai-gateway-on-a-shape-masked-sample.md),
whose sample is fully masked, and so beyond
[ADR 0028](0028-the-statement-tool-reads-statements-in-the-browser-and-keeps-nothing.md)'s
"only the masked sample leaves the browser".

- **What is sent:** the distinct payee names, as the statements print them,
  cut to 60 characters, at most 300 (the biggest spenders first; the rest
  stay for the user to sort). Never an amount, date, memo, account, card
  number or file name. A card whose own statement wasn't added is one line
  of its monthly charges and isn't sent at all. A payee name can be a
  person's name (a transfer to someone); the owner accepted that when he
  picked AI on payee names.
- **Where it goes:** Vercel AI Gateway on the app's Vercel team, with the
  same model setting as column detection (`IMPORT_DETECTION_MODEL`), through
  `sortStatementPayees`, which checks the Budget first. No personal AI
  account is involved. Nothing is stored: the answer goes straight back to
  the browser.
- **Told in the flow:** the spending step says that only payee names are
  sent, never amounts or dates, whenever sorting is on.
- **Off or failing:** with no Gateway credential (local dev, e2e), sorting
  is off and nothing is sent. A timeout (20 s), an error or an unusable
  answer leaves every payee as Other for the user to sort. The answer is
  checked: one known group per index, anything else ignored.
- **The user decides:** every payee's group can be changed, and the totals
  per group follow. "Not spending" (own transfers, savings, investments)
  is left out of the totals.

Spending itself is worked out in the browser (`src/lib/statementSpending.ts`):
bank money out, except a card's charges when its statement was added
(its purchases count instead, with refunds netted); bank money in isn't
spending. Card statement files are read like the bank's, with a single
amount column's sign flipped as File Import does for a card account.
