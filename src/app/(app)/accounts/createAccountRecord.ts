import type { Prisma } from "@prisma/client";
import { auditedCreate } from "@/lib/audit";
import { isDebtAccountType, type AccountType } from "@/lib/accountTypes";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { readyToAssignCategoryId } from "@/lib/systemCategories";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { ensurePaymentCategory, startingBalanceCategoryId } from "@/lib/paymentCategories";
import { upsertTargetRow } from "@/lib/targetRowWrite";
import { findOrCreatePayee } from "./ledger";

/**
 * Creates an Account with its Starting Balance row (and, for a card or line
 * of credit, its Payment Category, ADR 0010, with a target for any debt it
 * starts with, ADR 0042), audited (ADR 0002), on the
 * caller's `tx`. Shared by createAccount and the statement tool's
 * openStatementCards (#342). Not a server action: callers resolve and
 * authorize `budgetId` and the actor first.
 */
export async function createAccountRecord(
  tx: Prisma.TransactionClient,
  input: { budgetId: string; actorId: string; name: string; type: AccountType; balance: number },
): Promise<string> {
  const { budgetId, actorId, name, type, balance } = input;
  // Cards and lines of credit default to on-budget (ADR 0010). Every other
  // type already did.
  const onBudget = true;

  const account = await auditedCreate({
    tx,
    budgetId,
    entityType: "ACCOUNT",
    actorId,
    apply: () =>
      tx.account.create({
        data: { budgetId, name, type, balance, onBudget },
      }),
    entityId: (a) => a.id,
    fields: () => ({ name, type, balance, onBudget }),
  });

  // The starting balance (even 0) is recorded as a real transaction (the
  // same "Starting Balance" convention YNAB itself uses) so the
  // account's transaction list always sums to its balance, and a new
  // account always has a row whose amount and date can be edited.
  const payeeId = await findOrCreatePayee(tx, budgetId, STARTING_BALANCE_PAYEE, actorId);
  // An on-budget Starting Balance is Ready to Assign income (ADR 0008),
  // except a negative card balance, which stays uncategorized and outside
  // the budget (ADR 0010).
  const categoryId =
    isDebtAccountType(type) && balance < 0
      ? null
      : startingBalanceCategoryId(type, balance, await readyToAssignCategoryId(tx, budgetId));

  await auditedCreate({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    actorId,
    apply: () =>
      tx.transaction.create({
        data: {
          accountId: account.id,
          payeeId,
          categoryId,
          date: new Date(),
          amount: balance,
          memo: "Starting balance",
          cleared: "RECONCILED",
        },
      }),
    entityId: (t) => t.id,
    fields: (t) => ({
      accountId: account.id,
      payeeId,
      categoryId,
      date: t.date,
      amount: balance,
      memo: "Starting balance",
    }),
  });

  if (isDebtAccountType(type)) {
    const payment = await ensurePaymentCategory(tx, {
      budgetId,
      actorId,
      account: { id: account.id, name, closed: false },
    });
    // The debt it starts with stays outside the budget math (ADR 0010), so
    // a target for it keeps it in view: underfunded until money is assigned
    // to pay it (ADR 0042).
    if (balance < 0) {
      await upsertTargetRow(
        tx,
        { budgetId, actorId, categoryId: payment.id, month: currentBudgetMonth() },
        { kind: "BALANCE", cadence: null, amount: -balance, weekday: null, dueDay: null, dueDate: null },
        null,
      );
    }
  }

  return account.id;
}
