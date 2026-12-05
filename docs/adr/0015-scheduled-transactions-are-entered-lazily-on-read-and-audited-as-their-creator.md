# Scheduled transactions are entered lazily on read, and audited as their creator

A Scheduled Transaction (#243) is a separate `ScheduledTransaction` row, not
a `Transaction` with a future date. It holds the Account, payee, category,
amount, memo, an optional Transfer target Account, a frequency, the next
occurrence date, and the day it was anchored on. Until an occurrence is
**entered**, it touches nothing: no `Account.balance`, Available, Ready to
Assign, Activity, Target or reconcile figure reads it. That is YNAB's rule,
and keeping schedules out of `Transaction` means none of those queries
needs a filter to stay correct.

**Entry happens on read, not from a cron.** Before the budget page, the
Accounts page, an Account register or `/accounts/all` reads its data, the
server enters every occurrence of that Budget's schedules dated today (UTC)
or earlier, oldest first, so a weekly schedule left for three weeks enters
three transactions. Each occurrence is entered with its own date, through
the same paths a person uses (`createTransferPair` for a Transfer, per
[ADR 0007](0007-transfers-are-paired-self-linked-transactions-and-on-budget-locks-once-used.md)).

Entry is idempotent under concurrency. Each occurrence first advances the
schedule with a conditional update (`WHERE nextDate = <the date read>`),
inside the database transaction that creates the row. A second request that
read the same date updates nothing, so it enters nothing. Postgres makes
that request wait on the row lock and then re-check the condition. So by the
time any page reads its data, every due occurrence has been entered,
whichever request entered it.

**Audit:** `AuditEntry.actorId` is always a User
([ADR 0002](0002-audit-entry-is-a-single-polymorphic-table-with-field-diffs.md)).
An automatically entered occurrence writes the usual `TRANSACTION`
"created" entry, one per row of a Transfer pair. Its actor is the
**schedule's creator**, and its diff carries `scheduledTransactionId`, so
the entry says whose standing instruction produced the row. Creating,
editing, skipping, entering early and deleting a schedule are audited as
`SCHEDULED_TRANSACTION` entries under the person who did it.

**Enter now** enters the next occurrence dated today, not on its scheduled
date, because the money moved today. **Skip** advances without entering. A
**Once** schedule is deleted after either. There is no end date: a
repeating schedule runs until it's deleted.

## Considered Options

- **A daily Vercel cron**: rejected. Crons run only on production, so
  previews and e2e would need a separate trigger. On this plan they're
  also limited to once a day, so a schedule could show as due for hours.
  The only reader of a Budget's data is its own pages, so entering on read
  produces the same result.
- **Cron plus lazy entry**: rejected as two paths for one outcome.
- **No audit entry for automatic entry**: rejected because a transaction
  would appear in the register with no history behind it.
- **Future-dated `Transaction` rows flagged as scheduled**: rejected for
  the same reason ADR 0007 rejected a separate Transfer table, in reverse:
  every balance, Available, Activity, import and reconcile query would
  need to exclude them.

## Consequences

Rendering any of those four pages can write to the database. A Budget
that nobody opens doesn't get its occurrences entered until someone does,
and then they are all entered at once, each with its own date. Deleting a
Category re-points its schedules to the replacement
([ADR 0012](0012-deleting-a-category-is-a-hard-delete-that-merges-into-a-replacement.md)).
Schedules don't change whether a replacement is needed: only transactions
do. With no replacement, the schedules are set to Uncategorized explicitly,
and audited.
Closing or deleting an Account removes its schedules and the Transfer
schedules that target it, so nothing is ever entered into a closed Account.
