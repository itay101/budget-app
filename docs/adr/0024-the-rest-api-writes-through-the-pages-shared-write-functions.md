# The REST API writes through the pages' shared write functions

The read-only REST API (ADR 0022) and the MCP server (ADR 0023) let a
connected app look at a budget. #278 and the write plan in #285 add the
first writes: transactions (create, edit, delete, splits, approve, flag,
cleared) and the amount assigned to a category in a month. This ADR settles
how those writes are made, who may make them, how much an app may ask for,
and how the audit trail remembers them.

## Decision

### One write path for the pages and the API

The pages' server actions already hold the rules for every write: who may
touch an account, which category a split line may use, when a reconciled
row can't change, which audit entries to record. The API must not grow a
second copy of those rules.

So each write the API offers now lives in a shared function beside its
action, which takes the acting User instead of reading the session:
`createTransactionAs`, `updateTransactionAs`, `deleteTransactionAs`,
`approveTransactionsAs`, `setTransactionsFlagAs` and
`setTransactionsClearedAs` (`accounts/transactionWrites.ts`),
`saveSplitTransactionAs` (`accounts/splitWrites.ts`) and `setAssignedAs`
(`budget/assignWrites.ts`). The server action is a thin wrapper that finds
the signed-in User and calls the same function. `src/lib/api/writes.ts`
turns a YNAB-shaped request into calls to these functions and nothing else.

A `UserError` from a shared function becomes a 404 when it says the thing
wasn't found, and a 400 otherwise, with the same message the page shows.

### Endpoints, in YNAB's shape

| Method | Path | Does |
|---|---|---|
| POST | `/api/v1/plans/{plan}/transactions` | creates one (`transaction`) or several (`transactions`) |
| PATCH | `/api/v1/plans/{plan}/transactions` | edits several by id |
| PUT | `/api/v1/plans/{plan}/transactions/{id}` | edits one |
| DELETE | `/api/v1/plans/{plan}/transactions/{id}` | deletes one |
| PATCH | `/api/v1/plans/{plan}/months/{month}/categories/{id}` | sets `budgeted` for that month |

Bodies, statuses (201 for a create, 209 for a bulk edit) and answers follow
YNAB's, in milliunits. Where the app does something YNAB doesn't, or the
other way round, the API refuses with a 400 rather than guess:

- `cleared: "reconciled"` (reconciling stays on the page) and unclearing a
  reconciled row;
- `approved: false` (the app has no way to unapprove);
- `import_id` (file import has its own matching, ADR 0019);
- moving a transaction to another account.

A bulk request holds at most 100 transactions. Every item is checked before
the first is saved, so a bad item refuses the whole request; the saving
itself goes item by item, not in one database transaction, because each
shared function runs its own.

There are no write routes under the `budgets/` alias: it only aliases the
top-level list.

### Only a read-and-write grant may write

An API Grant already carries a scope chosen on the consent page. A write
from a client whose grant is read-only gets YNAB's 403 `unauthorized_scope`
(id `403.3`), before the body is read.

### 200 requests an hour for each connected app, counted in Postgres

Every request through a bearer token, reads included and on the MCP
endpoint too, counts against its API Grant: 200 in each clock hour, as
YNAB does. The count lives in `ApiRequestWindow` (grant, hour start, count),
raised with one `INSERT … ON CONFLICT DO UPDATE … RETURNING`, so concurrent
serverless functions can't lose a count. Over the limit the API answers 429
with `Retry-After` set to the seconds left in the hour.

Postgres instead of a cache service, because the app has no other one and
one row a grant an hour is small. The first request of each hour deletes
that grant's older windows, so no cron job is needed to prune them.

### The audit trail remembers which app made a change

`AuditEntry` gains a nullable `apiClientName`. The API runs each write
inside `withApiClient(grant.clientName, …)`, an `AsyncLocalStorage` scope,
and `recordAuditEntry`/`recordAuditEntries` copy the name onto every entry
they write in that scope. The shared write functions don't need a new
argument, and a change made on a page keeps `null`.

The app has no screen that shows the audit history yet, so "via Claude" is
recorded but not shown anywhere.

### The MCP server gets the same writes as tools

For a read-and-write grant, the MCP server (ADR 0023) adds four tools:
`create_transaction`, `update_transactions` (up to 100 at once),
`delete_transaction` and `set_category_assigned`. A read-only grant doesn't
see them, and its instructions still say read-only. Each tool passes its
input, in the API's field names, through the same readers and writers in
`src/lib/api/writeInput.ts` and `writes.ts`, inside `withApiClient`, so a
tool refuses what the API refuses, with the same message as a tool error.
`delete_transaction` is marked destructive, so a client can ask the user
first; the server's instructions ask for that too, and mention the hourly
limit so an assistant batches its changes.

## Out of scope

Scheduled transactions, payees, categories and groups, `import_id`, and a
screen for the audit history.
