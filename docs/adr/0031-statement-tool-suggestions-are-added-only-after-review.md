# Statement Tool suggestions are added only after review

The Statement Tool's last steps (#344, plan #336) turn the sorted spending
and the user's goals into a suggested plan of categories and targets. The
owner picked **the closest template, adjusted**, **average, rare costs
yearly**, goals **picked from a short list**, and **add only, after
review**.

- **Worked out in the browser.** The plan (`src/lib/statementPlan.ts`,
  `src/lib/statementTargets.ts`, `src/lib/statementGoals.ts`) is built
  client-side from the spending, as the rest of the tool is
  ([ADR 0028](0028-the-statement-tool-reads-statements-in-the-browser-and-keeps-nothing.md)).
- **The closest template.** Each everyday template (not Blank, not the
  Hebrew-only Household list, not the templates for one event such as a
  move or a wedding) is scored by how much of the spending its categories
  can name. A category names a Spending Group only when its name is a
  general one for the whole group ("Groceries", "Utilities", "Eating Out",
  "Insurance"), emoji and case ignored; "Electric" or "Pet Insurance" would
  mislabel a group that holds every bill or every premium. The template
  that names the most spending, by amount, wins; Beginner when none names
  any.
- **Adjusted.** One category per Spending Group with spending: named and
  grouped as in that template where it has a match (in the user's
  language), and after the Spending Group, under "Everyday spending",
  where it doesn't. A template category with no spending isn't suggested.
  "Not spending" is left out. Each goal becomes a category under "Goals".
- **Targets** ([ADR 0011](0011-category-targets-are-effective-from-month-rows.md)):
  a cost seen in three or more of the statement's months gets a monthly
  Set aside of its average; one seen in only one or two (and not in every
  month of a short statement) gets a yearly Set aside of what it came to,
  due on the date of its biggest charge, next time round (YNAB's For
  Later). A goal gets a dated Have a balance of. Amounts round up to a
  whole unit of the currency.
- **Review, then add only.** The review step lists every suggestion
  ticked, except a category the Budget already has with a target this
  month: that one starts unticked, and ticking it replaces the target.
  Applying (`applyStatementPlan`) adds groups, categories and target rows
  starting this month, in one transaction, each audited
  ([ADR 0002](0002-audit-entry-is-a-single-polymorphic-table-with-field-diffs.md)).
  It never deletes or renames anything. A category name the Budget
  already has (in any group, emoji, spaces and case ignored) is used, not
  duplicated; so is a group name.
- **What's sent.** Only the kept group and category names with their
  targets go to the server, never a statement row, payee or figure from
  the files. Cards keep their own step: each is opened, with today's
  balance, when the user confirms it there (ADR 0028), before the plan.

## Considered options

- **Asking the AI to pick the template and names:** rejected because it
  would send the spending's shape beyond payee names
  ([ADR 0029](0029-the-statement-tool-sends-payee-names-to-the-apps-ai-to-sort-spending.md))
  and make the plan harder to test.
- **One category per template category, splitting a group's spending
  between them:** rejected because a payee belongs to one Spending Group,
  so there's no honest way to split it.
- **Moving the cards into the review step:** rejected for now because the
  cards step already confirms each card and its balance, and the slice 1
  e2e test covers it as is.
