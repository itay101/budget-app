# A built-in Credit Card Interest category

YNAB keeps one Credit Card Interest category per plan, shared by every
card (its "Credit card interest" article): it isn't shown in the plan,
can't be assigned to, is left out of Reflect and can't be deleted, and
"Interest charges won't move money to your Credit Card Payment category".
The owner asked for YNAB parity on Jan 1 2027 (#387). Before this, an
interest charge went in an ordinary category (some templates ship one),
where it showed as credit overspending and never reached the card's
Payment Category anyway.

Every budget gets a system **Credit Card Interest** group
(`CategoryGroupSystemKind.CREDIT_CARD_INTEREST`) holding one **Credit Card
Interest** category (`CategorySystemKind.CREDIT_CARD_INTEREST`), seeded
with a new budget and backfilled for existing ones. It sits last in the
transaction pickers (sort order 100000). Like the other system rows
(ADR 0008) it can't be renamed, hidden, moved, deleted, assigned to or
given a target. A transaction may use it only on an on-budget card or line
of credit; anywhere else the money would leave the budget without a
category.

It needs no rule in the budget math: the budget page loads only ordinary
groups and Credit Card Payments, and Ready to Assign counts only Inflow:
Ready to Assign, so an interest charge only raises what the card owes. The
card's Payment Category then shows it as Underfunded
([ADR 0042](0042-a-payment-category-with-no-target-is-underfunded-by-what-its-card-owes.md)).
Reflect already leaves out every system category.

## Consequences

Two migrations: the enum values first, since Postgres can't use a new enum
value in the transaction that adds it, then the backfill. Existing interest
transactions in ordinary categories stay where they are. A Fresh Start
copies the group with the rest of the setup (ADR 0030).
