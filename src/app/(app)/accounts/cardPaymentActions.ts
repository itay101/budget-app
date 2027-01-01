"use server";

import { prisma } from "@/lib/prisma";
import { requireAccountAccess } from "@/lib/authorization";
import { getBudgetMonthRows } from "@/lib/budget";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { isDebtAccountType } from "@/lib/accountTypes";
import { cardPaymentSide, suggestedCardPayment } from "@/lib/cardPaymentAmount";
import { transferPayeeName } from "@/lib/transfers";
import { resolveTransferTarget } from "./transfers";

/** Whether a transfer from the register to the named account pays a card,
 * and which card. */
async function paymentSide(budgetId: string, accountId: string, otherAccountName: string) {
  const other = await resolveTransferTarget(prisma, budgetId, accountId, transferPayeeName(otherAccountName));
  if (!other) return null;
  const accounts = await prisma.account.findMany({
    where: { id: { in: [accountId, other.id] } },
    select: { id: true, onBudget: true, type: true },
  });
  const side = (id: string) => {
    const account = accounts.find((candidate) => candidate.id === id);
    return { id, onBudget: account?.onBudget ?? false, debt: isDebtAccountType(account?.type ?? "") };
  };
  return cardPaymentSide(side(accountId), side(other.id));
}

/** The card's Payment Category Available this month. */
async function paymentAvailable(budgetId: string, cardId: string): Promise<number> {
  const [category, rows] = await Promise.all([
    prisma.category.findUnique({ where: { paymentForAccountId: cardId }, select: { id: true } }),
    getBudgetMonthRows(budgetId, currentBudgetMonth()),
  ]);
  const all = [...rows.groups.flatMap((group) => group.categories), ...rows.hiddenCategories];
  return all.find((row) => row.id === category?.id)?.available ?? 0;
}

/** The card's cleared balance: cleared and reconciled rows, split lines left out (ADR 0016). */
async function clearedBalance(cardId: string): Promise<number> {
  const cleared = await prisma.transaction.aggregate({
    where: { accountId: cardId, parentTransactionId: null, cleared: { in: ["CLEARED", "RECONCILED"] } },
    _sum: { amount: true },
  });
  return cleared._sum.amount ?? 0;
}

/**
 * What a new transfer in a register should fill in when it pays a card
 * (ADR 0047): the card's Payment Category Available this month, capped at
 * the cleared balance it owes, as an inflow in the card's register or an
 * outflow in the cash account's. Null when the transfer isn't a card
 * payment or there's nothing to pay.
 */
export async function suggestCardPayment(
  formData: FormData,
): Promise<{ amount: number; direction: "inflow" | "outflow" } | null> {
  const accountId = String(formData.get("accountId") ?? "");
  const otherAccountName = String(formData.get("otherAccountName") ?? "").trim();
  if (!accountId || !otherAccountName) return null;

  const { budgetId } = await requireAccountAccess(accountId);
  const side = await paymentSide(budgetId, accountId, otherAccountName);
  if (!side) return null;
  const [available, cleared] = await Promise.all([paymentAvailable(budgetId, side.cardId), clearedBalance(side.cardId)]);
  const amount = suggestedCardPayment(available, cleared);
  return amount > 0 ? { amount, direction: side.direction } : null;
}
