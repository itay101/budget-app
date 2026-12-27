# A Fresh Start copies the setup into a new budget and archives the old one

YNAB's **Fresh Start** lets someone start a plan over without rebuilding it:
a new plan keeps the setup and drops the history, and the old plan stays as
an archived copy with today's date in its name. The YNAB parity map (#240)
left it out. This follows YNAB's help page ("Plan Resets and Fresh Starts").

- **Where:** "Make a Fresh Start" in the budget switcher's menu, for the
  current budget, only when the signed-in User is its **Owner** and it isn't
  already an archive. A dialog says what comes along and what stays behind
  and asks the new budget's name, starting with the current one. Nothing is
  lost, so there's no type-the-name step.
- **Copied** into the new budget: category groups and categories (hidden
  ones too), the system Inflow and Credit Card Payments groups, targets and
  Expected Income as they stand from the current Budget Month on (ADR 0011,
  ADR 0017), payees (hidden ones too) and their rename rules (ADR 0021),
  flag names, every **open** account with its type and on/off-budget
  setting, Collaborators, and the Users' default-Budget marks.
- **Not copied:** transactions, assigned amounts (`CategoryMonth`), target
  snoozes, closed accounts and their Payment Categories.
- **Account balances:** each copied account starts with a **zero Starting
  Balance dated today**, as YNAB does for an account with no bank
  connection. The Owner edits it to the bank's balance and assigns that
  money again. (The Owner's pick, Dec 23: "Zero, like YNAB".)
- **Scheduled Transactions** that are due are entered in the old budget
  first (ADR 0015). Then they **move** to the new budget: the archive keeps
  none, so opening it never enters anything new. Schedules that touch a
  closed account don't come across. Pending Collaborator Invites move too.
- **The archive** is the old `Budget` row, renamed "<name> (Archived
  YYYY-MM-DD)" in the Owner's Locale, with `archivedAt` set. It keeps every
  row, stays readable and editable by its Owner and Collaborators, is
  tagged "Archived" in the switcher, and can be deleted like any budget.
  Fallbacks that pick "the oldest budget" (the app's current budget, the
  API's `default`/`last-used`) choose a budget that isn't an archive first.
- **Currency:** the per-owner partial unique index on `(ownerId, currency)`
  now covers only Budgets that are neither deleted nor archived, so the new
  budget takes the same currency and an archive never blocks one.
- **Audit (ADR 0002):** one BUDGET entry on each side, "archived" on the old
  budget and "fresh start" on the new one, each naming the other, rather
  than a "created" entry for every copied row.

The work is `makeFreshStart` and the pure `planFreshStart`
(`src/lib/freshStart.ts`), behind the `freshStartBudget` server action.

## Considered options

- **Carry each account's current balance** — offered; the Owner first
  picked it, then changed to YNAB's zero.
- **Reset the budget in place** (delete its transactions and assignments) —
  rejected: YNAB keeps the old plan, and an in-place reset loses history
  that can't be brought back.
- **Copy the schedules and leave them in the archive too**, as YNAB does —
  rejected: this app enters schedules when a budget is opened, so the
  archive would keep changing; YNAB itself suggests deleting them there.
- **A separate "archived" flag that hides the budget** — rejected: YNAB's
  archive opens from the same menu, and the Owner may want to look back.
