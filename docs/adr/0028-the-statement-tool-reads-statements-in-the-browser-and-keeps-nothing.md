# The Statement Tool reads statements in the browser and keeps nothing

> Amended by [ADR 0032](0032-the-statement-tool-saves-its-analysis-to-the-budget.md):
> the files and their rows are still never kept, but the analysis worked out
> from them is saved to the Budget from the spending step on.

The Statement Tool (#342, plan #336) asks for the last 6 months of a bank
account's statement to suggest what to add to a Budget, starting with the
credit cards the account paid. The owner picked **analysis only**: the
statement is read for suggestions and then dropped, and the Budget starts
from today, as YNAB does.

- **Where it's read:** in the browser, with File Import's own parsing (CSV
  and .xlsx, `readImportFile`, `buildImportPreview`). The file is never
  uploaded. No row becomes a transaction, and nothing from it is stored,
  in the database or in `localStorage` (the tool doesn't save a column
  mapping, unlike File Import's per-account one).
- **What can leave the browser:** only column detection's masked sample,
  exactly as [ADR 0014](0014-import-column-detection-uses-ai-gateway-on-a-shape-masked-sample.md)
  sets it out, through `detectStatementColumns`, which checks the Budget
  instead of an Account. With detection off the tool goes straight to the
  mapping step and sends nothing.
- **Unreadable files aren't reported.** File Import files an unreadable
  file as a private bug report with the file attached
  ([ADR 0013](0013-unreadable-import-files-are-kept-privately-and-auto-reported.md)).
  The Statement Tool doesn't, because that would keep a statement the user
  was told isn't kept. It shows the error and asks for another file.
- **Finding cards** (`src/lib/statementCards.ts`): an outflow whose payee
  or memo names a card issuer (Israeli issuers first, Hebrew and English
  spellings, then generic "credit card" wording) is a card's monthly
  charge; the last four digits the row shows, when it shows any that
  aren't a year, tell two cards of one issuer apart. The user confirms,
  renames, removes or adds cards; nothing is opened unseen.
- **Opening cards is add only:** each confirmed card becomes a Credit Card
  account whose Starting Balance is minus what it owes today (ADR 0010
  then gives it a Payment Category). A name the Budget already has is
  skipped, never merged or replaced. All cards open in one transaction,
  through the same `createAccountRecord` as Add account, so they're audited
  the same way (ADR 0002).

Later slices send distinct payee names to the app's own AI to sort
spending (#343, [ADR 0029](0029-the-statement-tool-sends-payee-names-to-the-apps-ai-to-sort-spending.md))
and add the categories and targets the user keeps (#344,
[ADR 0031](0031-statement-tool-suggestions-are-added-only-after-review.md)),
which go beyond this record.
