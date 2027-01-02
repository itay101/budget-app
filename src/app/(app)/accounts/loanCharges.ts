import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { auditedCreate } from "@/lib/audit";
import { todayUTC } from "@/lib/scheduleOccurrences";
import { LOAN_ACCOUNT_TYPES, loanChargeMonths, loanChargesStartAfter, monthlyInterest } from "@/lib/loans";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";

type Tx = Prisma.TransactionClient;

/** Payees of the rows a loan gets each month (ADR 0051). */
export const INTEREST_CHARGE_PAYEE = "Interest Charge";
export const ESCROW_PAYEE = "Escrow and Fees";

type LoanForCharges = {
  id: string;
  budgetId: string;
  createdAt: Date;
  interestRate: number | null;
  escrow: number | null;
  interestChargedThrough: Date | null;
};

async function addCharge(
  tx: Tx,
  {
    loan,
    actorId,
    payeeName,
    amount,
    date,
    memo,
  }: { loan: LoanForCharges; actorId: string; payeeName: string; amount: number; date: Date; memo: string },
) {
  if (amount <= 0) return;
  const payeeId = await findOrCreatePayee(tx, loan.budgetId, payeeName, actorId);
  await auditedCreate({
    tx,
    budgetId: loan.budgetId,
    entityType: "TRANSACTION",
    actorId,
    apply: () =>
      tx.transaction.create({
        // Off budget, so no category (ADR 0007). It's an ordinary row: the
        // user can change its amount to match the lender's statement.
        data: { accountId: loan.id, payeeId, categoryId: null, date, amount: -amount, memo, cleared: "CLEARED" },
      }),
    entityId: (t) => t.id,
    fields: () => ({ accountId: loan.id, payeeId, categoryId: null, date, amount: -amount, memo }),
  });
  await applyBalanceDelta(tx, loan.id, -amount);
}

/**
 * Adds one month's interest, and escrow on a mortgage, to a loan, dated
 * the month's first day (ADR 0051). Interest is on what was owed at the
 * end of the month before, from the loan's own rows. The compare-and-set
 * on `interestChargedThrough` makes it idempotent: a second request that
 * read the same month matches nothing and writes nothing.
 */
async function chargeMonth(
  tx: Tx,
  { loan, month, expected, actorId }: { loan: LoanForCharges; month: Date; expected: Date | null; actorId: string },
): Promise<boolean> {
  const { count } = await tx.account.updateMany({
    where: { id: loan.id, interestChargedThrough: expected },
    data: { interestChargedThrough: month },
  });
  if (count !== 1) return false;

  const before = await tx.transaction.aggregate({
    where: { accountId: loan.id, parentTransactionId: null, date: { lt: month } },
    _sum: { amount: true },
  });
  const owed = -(before._sum.amount ?? 0);
  await addCharge(tx, {
    loan,
    actorId,
    payeeName: INTEREST_CHARGE_PAYEE,
    amount: monthlyInterest(owed, loan.interestRate ?? 0),
    date: month,
    memo: "Interest",
  });
  await addCharge(tx, {
    loan,
    actorId,
    payeeName: ESCROW_PAYEE,
    amount: loan.escrow ?? 0,
    date: month,
    memo: "Escrow and fees",
  });
  return true;
}

/**
 * Adds every month's interest (and escrow) that's due on the budget's open
 * loans, up to this month (ADR 0051). Runs where due scheduled transactions
 * are entered, so a page never shows a loan without this month's charge.
 * The budget owner is the actor, as nobody is there to press a button.
 */
export async function enterDueLoanCharges(budgetId: string, today: Date = todayUTC()): Promise<number> {
  const loans = await prisma.account.findMany({
    where: { budgetId, closed: false, type: { in: [...LOAN_ACCOUNT_TYPES] } },
    select: {
      id: true,
      budgetId: true,
      createdAt: true,
      interestRate: true,
      escrow: true,
      interestChargedThrough: true,
      budget: { select: { ownerId: true } },
    },
  });

  let charged = 0;
  for (const { budget, ...loan } of loans) {
    let expected = loan.interestChargedThrough;
    const from = expected ?? loanChargesStartAfter(loan.createdAt);
    for (const month of loanChargeMonths(from, today)) {
      try {
        const done = await prisma.$transaction((tx) =>
          chargeMonth(tx, { loan, month, expected, actorId: budget.ownerId }),
        );
        if (!done) break;
        expected = month;
        charged += 1;
      } catch (error) {
        console.error(`Could not add interest to loan ${loan.id}`, error);
        break;
      }
    }
  }
  return charged;
}
