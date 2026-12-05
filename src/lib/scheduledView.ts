import type { ScheduleFrequency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { transferPayeeName } from "@/lib/transfers";

/**
 * One row of a register's Scheduled section (#243), shaped from the
 * viewing account's side. A Transfer schedule shows in both accounts: in
 * the account it was set up from as-is, and in its target account
 * mirrored (amount negated, labelled with the other account). `mirrored`
 * rows can be entered, skipped or deleted there, but are edited from the
 * account that owns them.
 */
export type ScheduledRow = {
  id: string;
  nextDate: string; // YYYY-MM-DD (UTC)
  frequency: ScheduleFrequency;
  payeeName: string;
  categoryId: string;
  memo: string;
  amount: number; // milliunits, signed for the viewing account
  accountName: string;
  ownerAccountName: string;
  mirrored: boolean;
};

const scheduleViewInclude = {
  payee: { select: { name: true } },
  account: { select: { id: true, name: true } },
  transferAccount: { select: { id: true, name: true } },
} as const;

type ScheduleWithNames = {
  id: string;
  nextDate: Date;
  frequency: ScheduleFrequency;
  categoryId: string | null;
  memo: string | null;
  amount: number;
  payee: { name: string } | null;
  account: { id: string; name: string };
  transferAccount: { id: string; name: string } | null;
};

/** A schedule as a row, from `viewingAccountId`'s side (or its own
 * account's, on /accounts/all). */
export function toScheduledRow(s: ScheduleWithNames, viewingAccountId?: string): ScheduledRow {
  const mirrored = !!s.transferAccount && s.transferAccount.id === viewingAccountId;
  const otherName = mirrored ? s.account.name : s.transferAccount?.name;
  return {
    id: s.id,
    nextDate: s.nextDate.toISOString().slice(0, 10),
    frequency: s.frequency,
    payeeName: otherName ? transferPayeeName(otherName) : (s.payee?.name ?? ""),
    categoryId: s.categoryId ?? "",
    memo: s.memo ?? "",
    amount: mirrored ? -s.amount : s.amount,
    accountName: mirrored ? s.transferAccount!.name : s.account.name,
    ownerAccountName: s.account.name,
    mirrored,
  };
}

/**
 * The Scheduled section's rows, soonest first: one account's schedules
 * plus the Transfer schedules that target it, or every schedule in the
 * Budget when `accountId` is omitted (/accounts/all).
 */
export async function loadScheduledView({
  budgetId,
  accountId,
}: {
  budgetId: string;
  accountId?: string;
}): Promise<ScheduledRow[]> {
  const rows = await prisma.scheduledTransaction.findMany({
    where: accountId
      ? { budgetId, OR: [{ accountId }, { transferAccountId: accountId }] }
      : { budgetId },
    orderBy: [{ nextDate: "asc" }, { createdAt: "asc" }],
    include: scheduleViewInclude,
  });
  return rows.map((s) => toScheduledRow(s, accountId));
}
