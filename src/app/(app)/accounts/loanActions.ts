"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess } from "@/lib/authorization";
import { numberToMilliunits } from "@/lib/money";
import { isLoanAccountType } from "@/lib/loans";
import { parseISODateUTC, todayUTC } from "@/lib/scheduleOccurrences";
import { UserError } from "@/lib/userError";
import { createTransferPair } from "./transfers";

/**
 * Records a payment to a loan (ADR 0051): a transfer from an on-budget
 * account to the loan, taken from the loan's paired category, like YNAB's
 * Record Payment. The monthly interest and escrow charges already on the
 * loan are what the payment covers first; the rest lowers what's owed.
 */
export async function recordLoanPayment(formData: FormData): Promise<void> {
  const loanId = String(formData.get("loanAccountId") ?? "");
  const fromId = String(formData.get("fromAccountId") ?? "");
  const amount = numberToMilliunits(Number(formData.get("amount") ?? ""));
  const date = parseISODateUTC(String(formData.get("date") ?? "")) ?? todayUTC();
  if (!loanId || !fromId) throw new Error("loanAccountId and fromAccountId are required");
  if (!Number.isFinite(amount) || amount <= 0) throw new UserError("amountMustBePositive");

  const { user, budgetId } = await requireAccountAccess(loanId);
  const [loan, from] = await Promise.all([
    prisma.account.findUniqueOrThrow({
      where: { id: loanId },
      select: { id: true, name: true, type: true, onBudget: true, closed: true, loanCategory: { select: { id: true } } },
    }),
    prisma.account.findFirst({
      where: { id: fromId, budgetId, closed: false },
      select: { id: true, onBudget: true },
    }),
  ]);
  if (!isLoanAccountType(loan.type)) throw new UserError("notALoanAccount");
  if (!from) throw new UserError("transferAccountNotFound");

  await prisma.$transaction((tx) =>
    createTransferPair(tx, {
      budgetId,
      actorId: user.id,
      fromAccountId: from.id,
      fromOnBudget: from.onBudget,
      other: { id: loan.id, name: loan.name, onBudget: loan.onBudget, closed: loan.closed },
      date,
      amount: -amount,
      memo: null,
      // Leaving the plan for an off-budget loan takes a category (ADR 0007):
      // the paired one, or none when there isn't one yet.
      categoryId: from.onBudget ? (loan.loanCategory?.id ?? null) : null,
      linkTransactionId: null,
    }),
  );

  revalidatePath(`/accounts/${loan.id}`);
  revalidatePath(`/accounts/${from.id}`);
  revalidatePath("/accounts/all");
  revalidatePath("/budget");
}
