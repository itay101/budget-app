# Expected Income is effective-from-month rows on the Budget

**Expected Income** (#184) is the one Month Summary figure the user types in:
how much income they expect in a Budget Month, compared with Cost to Be Me
so they can see whether their Targets are affordable. It is stored like a
Target ([ADR 0011](0011-category-targets-are-effective-from-month-rows.md)),
as rows that each start at a Budget Month:

```
ExpectedIncome { budgetId, startMonth, amount? }   unique (budgetId, startMonth)
```

- `amount` is in milliunits. Null clears Expected Income from `startMonth` on,
  the way a `NONE` row removes a Target.
- Month M uses the latest row whose `startMonth` is on or before M. Setting it
  while viewing M upserts the row for M, so it applies from M onwards and
  earlier months keep their figure. Setting the figure already in effect
  writes nothing.
- Any member who can open the Budget can set it, Owners and Collaborators
  alike.
- It is audited through the `audited*` helpers as its own `AuditEntityType`,
  `EXPECTED_INCOME`, with `entityId` set to the row's id and a field diff on
  `amount` ([ADR 0002](0002-audit-entry-is-a-single-polymorphic-table-with-field-diffs.md)).

The Month Summary shows Expected Income after Cost to Be Me, then Expected
Income minus Cost to Be Me as a **Surplus** (0 or more) or a **Shortfall**
(below 0). The difference line is hidden while no Expected Income is set.

## Considered Options

- **One standing figure on `Budget`** (a nullable `expectedIncome` column,
  audited as a `BUDGET` update): rejected because editing it would rewrite
  the comparison for every past month, the same reason ADR 0011 rejected
  target fields on `Category`.
- **One row per Budget Month with no carry-forward**: rejected because the
  user would have to enter the same figure every month.
- **Deriving it from Scheduled Transactions** (scheduled inflows to Ready to
  Assign in M, [ADR 0015](0015-scheduled-transactions-are-entered-lazily-on-read-and-audited-as-their-creator.md)):
  rejected because income the user hasn't scheduled, such as irregular or
  variable pay, would be missing, and #184 asks for a figure the user enters.

## Consequences

A past month's Surplus or Shortfall only changes when that month's own Cost
to Be Me changes, never because Expected Income was edited later. Reading it
costs one extra row per page load, fetched with the Budget's currency.

This ADR was numbered 0016 when it was written, and the migration's header
comment still calls it that; #244's split transactions took 0016 first.
