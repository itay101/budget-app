# Budget App

A personal, YNAB-style budgeting app: budgets, accounts, categories, and
transactions, shared between an owner and invited collaborators.

## Language

**User**:
An authenticated identity that can own and/or collaborate on one or more
Budgets. Introduced alongside authentication; the app had no notion of a
user before. Account-deletion constraints on Budgets they own: [ADR 0004](docs/adr/0004-ownership-transfer-preserves-access-account-deletion-blocks-on-owned-budgets.md).
"Deleting your account" deactivates the User (a timestamp, never a row
removal) while truly deleting the underlying Supabase credentials; exact
schema and mirroring trigger: [ADR 0005](docs/adr/0005-user-invite-budgetmembership-schema-is-locked-users-deactivate-not-delete.md).
_Avoid_: implying account deletion removes the User row — it doesn't.

**Locale**:
The UI language a User reads the app in, currently English (`en`) or
Hebrew (`he`, right to left). Chosen per User, never per Budget, and stored
on the User; until they pick one it follows the browser. A Budget's
currency is separate. See [ADR 0018](docs/adr/0018-ui-language-is-a-per-user-locale-read-from-a-cookie.md).
_Avoid_: Language setting "of the budget" (there isn't one).

**Owner**:
The single User a Budget belongs to (`Budget.ownerId`), with exclusive
rights to invite/remove Collaborators, transfer ownership, and delete the
Budget. Every Budget has exactly one Owner at a time; ownership can be
transferred to an existing Collaborator ([ADR 0004](docs/adr/0004-ownership-transfer-preserves-access-account-deletion-blocks-on-owned-budgets.md)).
_Avoid_: Admin for a Budget role (there's no role above Owner inside a
Budget; the only admin is the app-level App Admin, who has no rights in
any Budget).

**Collaborator**:
A User, other than the Owner, granted access to read and edit a Budget's
accounts, categories, and transactions. Recorded as a row in
BudgetMembership. There is currently only one kind of Collaborator access
(full read/write) — no view-only or per-resource variants.
_Avoid_: Member, Editor, Viewer (no such distinction exists yet).

**BudgetMembership**:
The fact that a specific User is a Collaborator on a specific Budget.
Does not include the Owner — the Owner relationship lives on
`Budget.ownerId`, not as a BudgetMembership row. Carries no role: presence
in this table means "collaborator," full stop. Removal/leave mechanics:
[ADR 0004](docs/adr/0004-ownership-transfer-preserves-access-account-deletion-blocks-on-owned-budgets.md).
Exact fields/indexes: [ADR 0005](docs/adr/0005-user-invite-budgetmembership-schema-is-locked-users-deactivate-not-delete.md).

**Invite** (Collaborator Invite):
A pending, email-addressed request for someone to become a Collaborator
on a Budget, created by an Owner, converted into a BudgetMembership by a
sign-in with that email. Single-use. Resend / revoke / existing-account /
expiry mechanics: [ADR 0003](docs/adr/0003-invite-resend-and-existing-account-invites-route-around-a-non-idempotent-invite-api.md).
An Invite row's existence *is* "pending" — there's no status field; both
acceptance and cancellation delete the row outright. Exact fields/indexes:
[ADR 0005](docs/adr/0005-user-invite-budgetmembership-schema-is-locked-users-deactivate-not-delete.md).
_Avoid_: Invitation (either is fine informally, but "Invite" is the noun
used in code/schema).

**App Admin**:
The one app-level role, held by the app's owner: the only person who can
send App Invites and manage the app's users, from the Manage page. Sees
account facts of every User (sign-ins, Budget counts, Getting started
progress), but not a role inside any Budget: no view of what's in, and no
rights in, anyone else's Budget. See [ADR 0026](docs/adr/0026-app-invites-are-sent-only-by-the-app-admin.md)
and [ADR 0034](docs/adr/0034-the-app-admin-sees-account-facts-of-every-user.md).
Can **block** a User (they can't sign in until unblocked, nothing lost):
[ADR 0035](docs/adr/0035-blocking-a-user-marks-the-account-and-bans-it-in-supabase.md).
Can **remove** a User, the way they'd delete their own account:
[ADR 0036](docs/adr/0036-the-app-admin-removes-a-user-the-way-they-would-delete-their-own-account.md).
Can **start a User over**, their own account included: their Budgets become
archives and they answer the start question again:
[ADR 0037](docs/adr/0037-starting-a-user-over-archives-their-budgets-and-asks-the-start-question-again.md).
_Avoid_: Admin of a Budget (that's the Owner), superuser.

**App Invite**:
An App Admin's invite for someone to join the app and start a Budget of
their own. Names no Budget, so accepting it makes no BudgetMembership. It
arrives as an email and as a one-time link the App Admin sends
themselves; the link works once, for a week. An email that already has
an account can't get one. Cancel and resend work as for a Collaborator
Invite. See [ADR 0026](docs/adr/0026-app-invites-are-sent-only-by-the-app-admin.md).
_Avoid_: calling it an Invite unqualified (that's the Collaborator Invite).

**AuditEntry**:
A record that a User made a specific change to a Budget's data — scoped
to a Budget, covering every Budget-scoped mutation (not just
transactions). Data model, actor, and retention rules: [ADR 0002](docs/adr/0002-audit-entry-is-a-single-polymorphic-table-with-field-diffs.md).
_Avoid_: Audit log (that's the collection; AuditEntry is one row in it).

**Fresh Start**:
YNAB's way to start a Budget over: a new Budget with the old one's setup
(categories, targets, Expected Income, payees, schedules, open accounts,
Collaborators) and none of its history, each account starting at a zero
Starting Balance dated today. The old Budget becomes an **Archive**: kept,
renamed with "Archived" and the date, and no longer holding its currency.
Owner only. See [ADR 0030](docs/adr/0030-a-fresh-start-copies-the-setup-into-a-new-budget-and-archives-the-old-one.md).
_Avoid_: reset (nothing is deleted), copy budget.

**Budget Month**:
The calendar month (in UTC) that the budget view shows assignments and
activity for. Every assignment belongs to exactly one Budget Month, and
every Budget Month can be edited, past and future alike. Edits to an
earlier month carry forward into later months.
_Avoid_: Period, cycle (budgeting is strictly monthly).

**Transfer**:
A movement of money from one Account in a Budget to another, recorded as
two linked transactions, one in each Account, with opposite amounts. A
Transfer between two on-budget Accounts carries no category. When one side
is off-budget, the on-budget side is categorized like ordinary spending or
income. Storage and editing rules: [ADR 0007](docs/adr/0007-transfers-are-paired-self-linked-transactions-and-on-budget-locks-once-used.md).
_Avoid_: Move (that's moving money between categories, not accounts), transfer payee

**Scheduled Transaction**:
A transaction set up ahead of time, once or repeating (daily up to every
other year), including a Transfer. It is listed in the register's Scheduled
section and has no effect on any balance, Available or Ready to Assign until
it is **entered**. That happens on its date, automatically, the next time
the Budget is opened. It can also be entered early ("Enter now", dated
today) or skipped. A repeating one has no end date. Rules: [ADR 0015](docs/adr/0015-scheduled-transactions-are-entered-lazily-on-read-and-audited-as-their-creator.md).
_Avoid_: recurring transaction, future transaction (an entered row with a later date is still a transaction).

**Split Transaction**:
A transaction divided into **lines**, each with its own category, memo and
amount, which add up exactly to the transaction's amount. A line can also be
a Transfer to another Account. The split shows as one transaction in the
register and moves the Account's balance once; Activity and Available are
counted line by line. Introduced in #244. Rules: [ADR 0016](docs/adr/0016-split-transactions-are-child-transaction-rows-and-only-the-parent-moves-the-balance.md).
_Avoid_: Sub-transaction (fine informally; "line" is the term in the UI).

**Import Match**:
An imported transaction paired with one the user already entered in the same
Account: same amount, dates at most 10 days apart. The match merges into
the existing transaction, which keeps its own date, payee, category and memo
and becomes Cleared, instead of adding a copy. **Unmatch** splits it back
into two transactions. Introduced in #272. Rules: [ADR 0019](docs/adr/0019-imported-transactions-match-existing-rows-and-wait-unapproved.md).
_Avoid_: Duplicate (an exact re-import that's skipped, not a match).

**Statement Tool**:
A guided flow, Suggest from statements in the budget menu, that reads the
last 6 months of a bank account's statement in the browser and suggests what
to add to the Budget: first the credit cards the account paid (**Found
Card**s, each confirmed by the user before it is opened as a Credit Card
account), then, with each card's own statement where the user adds it, the
spending sorted into **Spending Group**s, then the user's goals, and last a
suggested plan of categories and targets from the closest template, added
only after review. It reads the statements only: no transaction is written
and no file is kept, though the analysis worked out from them (payee names,
groups, totals and goals) is saved to the Budget to pick up later.
Introduced in #342, #343 and #344, planned in #336.
Rules:
[ADR 0028](docs/adr/0028-the-statement-tool-reads-statements-in-the-browser-and-keeps-nothing.md),
[ADR 0029](docs/adr/0029-the-statement-tool-sends-payee-names-to-the-apps-ai-to-sort-spending.md),
[ADR 0031](docs/adr/0031-statement-tool-suggestions-are-added-only-after-review.md),
[ADR 0032](docs/adr/0032-the-statement-tool-saves-its-analysis-to-the-budget.md).
_Avoid_: File Import (which writes the rows into an account), statement import

**Spending Group**:
One of a fixed list of kinds of spending (Housing, Groceries, Eating out,
Bills & utilities, … Other, and Not spending) that the Statement Tool sorts
each payee into, the app's AI suggesting and the user deciding. A Spending
Group isn't a Category: the suggested plan maps each group with spending
onto one category, named from the closest template where it has a general
name for the group. Introduced in #343.
_Avoid_: category (a Budget's own), tag

**Unapproved**:
An imported transaction, matched or new, that the user hasn't reviewed yet.
The register marks it until it's approved. It counts in balances, Available
and Ready to Assign like any other transaction. Introduced in #272.
_Avoid_: Pending (a bank term for a different state).

**Combine (payees)**:
Merging two or more Payees into the one the user keeps. Every transaction,
split line and Scheduled Transaction of the others moves to the kept payee,
and the others are deleted. Amounts don't change. Renaming a payee onto
another payee's name offers Combine instead. Introduced in #274. Rules:
[ADR 0020](docs/adr/0020-payees-can-be-renamed-combined-hidden-and-deleted.md).
_Avoid_: merge (that's the word for categories on Delete Category).

**Hidden Payee**:
A Payee left out of the payee suggestions. Its transactions still show its
name. Typing its exact name on a transaction un-hides it. The built-in
payees (Starting Balance, Reconciliation Balance Adjustment) can't be
hidden. Introduced in #274. Rules:
[ADR 0020](docs/adr/0020-payees-can-be-renamed-combined-hidden-and-deleted.md).
_Avoid_: archived, deleted payee (a deleted payee is gone; only unused ones can be deleted).

**Payee Rename Rule**:
A rule on a Payee that says which imported payee names belong to it: the
bank's text is, contains, starts with or ends with the rule's text (any case).
A File Import uses the payee of the matching rule for the rows it creates,
instead of a payee made from the bank's text. Introduced in #276. Rules:
[ADR 0021](docs/adr/0021-payee-rename-rules-pick-the-payee-for-new-imported-rows.md).
_Avoid_: payee alias, auto-rename (existing transactions are never renamed).

**API Client**:
Another program that reads a User's budgets through the app's REST API
(`/api/v1`), such as the Owner's MCP server. It is registered by hand in
Supabase and signs a User in with OAuth; the User approves it on the consent
page. Introduced in #278. Rules:
[ADR 0022](docs/adr/0022-a-read-only-rest-api-in-ynab-shape-behind-supabase-oauth.md).
_Avoid_: integration, developer app (YNAB's name for it)

**API Grant**:
What one User let one API Client do: Read only or Read and write. Every API
request needs one for the token's User and client. The User sees and revokes
them on the Connected apps page; revoking ends the client's access at once.
A grant belongs to a User, not a Budget, so it reaches every Budget that
User can open. Introduced in #278. Rules:
[ADR 0022](docs/adr/0022-a-read-only-rest-api-in-ynab-shape-behind-supabase-oauth.md).
_Avoid_: scope (Supabase's scopes are only the OpenID ones), API key

**Flag**:
An optional color marker on a transaction, for following it up later (a
reimbursement, a dispute, a hold). There are six fixed colors (red, orange,
yellow, green, blue, purple) and a transaction has at most one. A Budget can
give a color a name (e.g. red = "Reimburse"), shared by its Owner and
Collaborators; an unnamed color shows its color name. Flags are purely
presentational: they never affect a balance, Available or Ready to Assign.
Each side of a Transfer has its own Flag. Introduced in #245.
_Avoid_: Tag, label (there's one Flag per transaction, not a set of tags).

**Move Money**:
Shifting assigned money within one Budget Month from one category to
another, or between a category and Ready to Assign. It changes only what is
assigned, never any transaction. Moving money to Ready to Assign un-assigns
it, and it can leave the category's assigned amount below zero. Moving
money from Ready to Assign assigns it, even when that leaves Ready to
Assign negative. That includes a Budget Month before the current one,
where it also lowers Ready to Assign in every later month. It starts from
a category, moving money out of it or into it, or from the Ready to
Assign drawer's Assign money form (#217).
_Avoid_: Transfer (that's money between Accounts), reallocate

**Delete Category**:
Removing a category permanently, unlike hiding it, which only changes the
view. With no transactions, everything it had assigned returns to Ready to
Assign. With transactions, the user picks a replacement category, which
takes its transactions and adds its assignments onto its own. Inflow: Ready
to Assign and Payment Categories can't be deleted. Rules: [ADR 0012](docs/adr/0012-deleting-a-category-is-a-hard-delete-that-merges-into-a-replacement.md).
_Avoid_: archive, remove (fine informally, but Delete is the action's name)

**Ready to Assign**:
Money in a Budget that has come in as income but isn't assigned to any
category yet. Income means an on-budget transaction categorized
**Inflow: Ready to Assign**, a system category that exists in every Budget
and can't be assigned to. Each Budget Month has its own figure. An earlier
month's figure counts only that month and the months before it. The
current month's figure also takes off money already assigned to future
months. Rules: [ADR 0008](docs/adr/0008-ready-to-assign-income-is-a-system-category.md),
[ADR 0009](docs/adr/0009-category-available-resets-at-month-rollover-derived-from-full-history.md).
_Avoid_: To Be Budgeted, unassigned, income category

**Uncategorized**:
An on-budget transaction that isn't a Transfer and has no category yet. It
counts as neither income nor spending in any real category until the user
categorizes it. The budget page totals these in the Uncategorized row, a
system group pinned at the top of the list. It can't take assigned money or a
Target, and isn't a Move Money or Auto-Assign option: categorizing the
transactions is the only way to clear it. Its overspending follows the same
cash and Credit Overspending rules as any category, and a positive Available
carries over until the inflow is categorized.
_Avoid_: implying uncategorized inflows are Ready to Assign income, because they aren't.

**Overspending**:
A negative Available in a category, the Uncategorized row included, at the
end of a Budget Month. Cash overspending stays red for the rest of that
month. At the next month the category starts again from zero, and the
shortfall comes out of that month's Ready to Assign. Credit overspending
never touches Ready to Assign. Rules: [ADR 0009](docs/adr/0009-category-available-resets-at-month-rollover-derived-from-full-history.md).
_Avoid_: debt (that's what's owed on a credit or loan Account), deficit

**Credit Overspending**:
Card spending in a Budget Month that its category didn't have the money to
cover, after the month's cash spending was covered first. It becomes debt
on the card instead of coming out of Ready to Assign. Rules: [ADR 0010](docs/adr/0010-credit-cards-get-a-payment-category-funded-cash-first-per-month.md).
_Avoid_: card overspending, yellow overspending

**Payment Category**:
The category holding the money set aside to pay one on-budget Credit Card or
Line of Credit Account, one per Account. It fills automatically as covered
card spending moves in, and Transfers to the card spend from it. Rules: [ADR 0010](docs/adr/0010-credit-cards-get-a-payment-category-funded-cash-first-per-month.md).
_Avoid_: credit card category, debt category

**Target**:
What a category should hold or receive, set by the user: Set aside an amount
each week, month or year, Refill up to an amount, or Have a balance of an
amount (by a date or with no date). A target starts at a Budget Month and
applies from then on until it's changed or removed, so earlier months keep
the target they had. Any category except Inflow: Ready to Assign can have
one. Rules: [ADR 0011](docs/adr/0011-category-targets-are-effective-from-month-rows.md).
_Avoid_: goal (YNAB's old word, still used in its API), budget (that's the whole plan)

**Underfunded**:
How much more a category needs assigned in a Budget Month to stay on track
for its Target. Spending in that month doesn't change it. The Budget's
Underfunded is the sum over all categories, plus overspending still to cover.
_Avoid_: shortfall (that's Expected Income below Cost to Be Me), needed
(fine informally, but Underfunded is the term)

**Snooze**:
Silencing a category's Target for one Budget Month, so its Underfunded counts
as zero that month. It wakes up automatically the next month and still counts
toward Cost to Be Me.
_Avoid_: pause, skip

**Cost to Be Me**:
The total that fully funding every Target would take in a Budget Month,
before anything already assigned is taken off. Undated Have a balance of
targets are left out.
_Avoid_: total targets, monthly need

**Expected Income**:
How much income the user expects in a Budget Month, a figure they type in,
compared with Cost to Be Me in the Month Summary. It applies from the month
it's set in onwards, until it's changed or cleared, and earlier months keep
the figure they had. Expected Income minus Cost to Be Me is a **Surplus**
when it's $0 or more and a **Shortfall** when it's below.
_Avoid_: planned income, salary, budgeted income

**Carried Over**:
The money a Budget Month starts with in its categories: the sum of every
category's positive Available at the end of the month before. Overspent
categories carry over nothing, because they start the month at zero.
_Avoid_: left over (that's leftover Ready to Assign in the Ready to Assign
breakdown), rollover

**Month Summary**:
The totals for one Budget Month, shown in the Ready to Assign drawer:
Carried Over + Assigned + Activity = Available, then cash Overspending,
Credit Overspending, Underfunded, Cost to Be Me and, when it's higher, the
next month's Cost to Be Me, then Expected Income and, once it's set, its
Surplus or Shortfall. It counts every category, hidden ones and
Payment Categories included, plus the Uncategorized row, but never Inflow:
Ready to Assign. Every month shows its own figures, past and future alike.
_Avoid_: inspector, month overview

**Next-Month Warning**:
A red flag on the Ready to Assign pill and drawer when the viewed Budget
Month's Ready to Assign is $0 or more but the next month's would be below
$0. Only the current month and later months show it. The next month's
figure is this month's Ready to Assign, minus this month's cash
Overspending, plus income dated next month. Credit Overspending never
counts. Assigning from Ready to Assign can't clear the warning, because it
lowers this month's figure by the same amount it covers. Only moving money
in from other categories, or new income, clears it.
_Avoid_: projected Ready to Assign (no forecast is stored or shown beyond
next month), negative balance alert

**Auto-Assign**:
Setting what is assigned to many categories in one Budget Month in a single
step, using one rule for the whole Budget or one category group: Underfunded,
Assigned or Spent Last Month, Average Assigned or Spent, Reduce Overfunding,
or Reset Available or Assigned. The user sees every change before confirming.
When Ready to Assign can't cover everything, overspending is covered first,
then Targets in order of when they're due, and the last category may get
only part of what it needs.
_Avoid_: quick budget (YNAB's old name), auto-fill
