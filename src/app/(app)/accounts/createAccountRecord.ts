import type { Prisma } from "@prisma/client";
import { auditedCreate } from "@/lib/audit";
import { isDebtAccountType, isOnBudgetType, type AccountType } from "@/lib/accountTypes";
import { isLoanAccountType, loanStartingBalance, type LoanDetails } from "@/lib/loans";
import { createLoanCategory } from "@/lib/loanCategories";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { readyToAssignCategoryId } from "@/lib/systemCategories";
import { ensurePaymentCategory, startingBalanceCategoryId } from "@/lib/paymentCategories";
import { findOrCreatePayee } from "./ledger";

/** A loan's details, and whether to create a category paired with it (ADR 0050). */
export type NewLoan = LoanDetails & { pairCategory: boolean };

/**
 * Creates an Account with its Starting Balance row (and, for a card or line
 * of credit, its Payment Category, ADR 0010; for a loan, its details and an
 * optional paired category, ADR 0050), audited (ADR 0002), on the caller's
 * `tx`. Shared by createAccount and the statement tool's
 * openStatementCards (#342). Not a server action: callers resolve and
 * authorize `budgetId` and the actor first.
 */
export async function createAccountRecord(
  tx: Prisma.TransactionClient,
  input: {
    budgetId: string;
    actorId: string;
    name: string;
    type: AccountType;
    balance: number;
    loan?: NewLoan;
  },
): Promise<string> {
  const { budgetId, actorId, name, type } = input;
  // The type decides, like YNAB (ADR 0050): Cash and Credit types are on
  // budget, Loans and Tracking types aren't.
  const onBudget = isOnBudgetType(type);
  const loan = isLoanAccountType(type) ? input.loan : undefined;
  // A loan's balance is what's owed, stored negative whatever was typed.
  const balance = isLoanAccountType(type) ? loanStartingBalance(input.balance) : input.balance;
  const details = loan
    ? { interestRate: loan.interestRate, minimumPayment: loan.minimumPayment, escrow: loan.escrow }
    : {};

  const account = await auditedCreate({
    tx,
    budgetId,
    entityType: "ACCOUNT",
    actorId,
    apply: () =>
      tx.account.create({
        data: { budgetId, name, type, balance, onBudget, ...details },
      }),
    entityId: (a) => a.id,
    fields: () => ({ name, type, balance, onBudget, ...details }),
  });

  // The starting balance (even 0) is recorded as a real transaction (the
  // same "Starting Balance" convention YNAB itself uses) so the
  // account's transaction list always sums to its balance, and a new
  // account always has a row whose amount and date can be edited.
  const payeeId = await findOrCreatePayee(tx, budgetId, STARTING_BALANCE_PAYEE, actorId);
  // An on-budget Starting Balance is Ready to Assign income (ADR 0008),
  // except a negative card balance, which stays uncategorized and outside
  // the budget (ADR 0010).
  // An off-budget row has no category (ADR 0007).
  const categoryId =
    !onBudget || (isDebtAccountType(type) && balance < 0)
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
    await ensurePaymentCategory(tx, {
      budgetId,
      actorId,
      account: { id: account.id, name, closed: false },
    });
  }

  if (loan?.pairCategory) {
    await createLoanCategory(tx, {
      budgetId,
      actorId,
      account: { id: account.id, name, minimumPayment: loan.minimumPayment },
    });
  }

  return account.id;
}
