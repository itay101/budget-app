# The Statement Tool saves its analysis to the Budget

The Statement Tool first kept nothing
([ADR 0028](0028-the-statement-tool-reads-statements-in-the-browser-and-keeps-nothing.md)):
leaving the page lost the analysis. The owner then asked that "the analysis
state will be persistent" and picked **save to the budget** over saving on
the device or saving progress only, so it can be picked up on any device.

- **What's saved:** from the spending step on, one `StatementAnalysis` row
  per Budget holds the analysis worked out from the files: each payee's
  name, its Spending Group, what it came to each month and its biggest
  charge, the number of months, whether the app's AI already sorted the
  names, the goals as typed, and the step the user is on. It's replaced on
  every change (a moment after the last one), so there is no history.
- **What isn't:** the statement files and their rows, the column mapping,
  and the cards step's drafts. Before the spending step nothing is saved;
  leaving the page there means uploading again.
- **Picking up:** the tool opens at the saved step (spending, goals, or the
  review rebuilt from the goals) and says so. Names already sorted aren't
  sent to the AI again. **Start over** removes the row and goes back to the
  bank statement.
- **Checked on the way in:** `parseSavedAnalysis` (`src/lib/statementAnalysis.ts`)
  takes a known version and step, 1 to 36 months, at most 1,000 payees with
  whole-number amounts, groups only for those payees, and at most 5 goals.
  The same check runs on read, so a row that no longer fits starts the tool
  over instead of breaking it.
- **Who sees it:** anyone with access to the Budget, Owner or Collaborator,
  like the rest of its data. It goes with the Budget (cascade), and a Fresh
  Start doesn't copy it.
- **Not audited.** It's the tool's working state, not Budget data the plan
  or the ledger uses; categories and targets applied from it are audited
  as before ([ADR 0031](0031-statement-tool-suggestions-are-added-only-after-review.md)).
- **Row level security** is on, with the same service-role-only policy as
  every other table.

## Considered options

- **Save on the device (`localStorage`):** nothing would reach the server,
  but the analysis would be lost on another browser or phone. Not picked.
- **Save progress only (steps and goals):** no spending figures kept, but
  the user would upload again to see the plan. Not picked.
- **Save the statement rows:** would let every step be picked up, but keeps
  a copy of the bank statement, which the tool promised not to do.
