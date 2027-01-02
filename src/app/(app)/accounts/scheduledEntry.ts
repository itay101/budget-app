import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { auditedCreate, diffFields, recordAuditEntries, recordAuditEntry } from "@/lib/audit";
import { dueOccurrences, todayUTC } from "@/lib/scheduleOccurrences";
import { applyBalanceDelta } from "./ledger";
import { createTransferPair } from "./transfers";
import { enterDueLoanCharges } from "./loanCharges";

type Tx = Prisma.TransactionClient;

/** The columns entering an occurrence needs, with both accounts' on-budget
 * flags for ADR 0007's Transfer category rule. */
export const scheduleForEntrySelect = {
  id: true,
  budgetId: true,
  accountId: true,
  payeeId: true,
  categoryId: true,
  amount: true,
  memo: true,
  frequency: true,
  anchorDate: true,
  nextDate: true,
  createdById: true,
  account: { select: { onBudget: true } },
  transferAccount: { select: { id: true, name: true, onBudget: true, closed: true } },
} as const satisfies Prisma.ScheduledTransactionSelect;

export type ScheduleForEntry = Prisma.ScheduledTransactionGetPayload<{
  select: typeof scheduleForEntrySelect;
}>;

/**
 * Moves a schedule from `expected` to `next` (deleting it when `next` is
 * null), but only if its next date is still `expected`. The compare-and-set
 * is what makes entry idempotent (ADR 0015): a second request that read
 * the same date waits on the row lock, then matches nothing.
 */
export async function advanceSchedule(
  tx: Tx,
  scheduleId: string,
  expected: Date,
  next: Date | null,
): Promise<boolean> {
  const where = { id: scheduleId, nextDate: expected };
  const { count } = next
    ? await tx.scheduledTransaction.updateMany({ where, data: { nextDate: next } })
    : await tx.scheduledTransaction.deleteMany({ where });
  return count === 1;
}

/**
 * Enters one occurrence of `schedule` as a transaction dated `date`, and
 * advances the schedule from `expected` to `next`, all inside the caller's
 * `tx`. Returns false, writing nothing, when the schedule had already
 * moved on (another request entered or skipped it).
 *
 * `actorId` is the person entering it (Enter now) or, for automatic
 * entry, the schedule's creator (ADR 0015). Every audit entry carries
 * `scheduledTransactionId`, so the new row's history says where it came
 * from.
 */
export async function enterOccurrence(
  tx: Tx,
  {
    schedule,
    date,
    expected,
    next,
    actorId,
    action = "entered",
  }: {
    schedule: ScheduleForEntry;
    date: Date;
    expected: Date;
    next: Date | null;
    actorId: string;
    action?: string;
  },
): Promise<boolean> {
  if (!(await advanceSchedule(tx, schedule.id, expected, next))) return false;

  const { budgetId, accountId, amount, memo, categoryId } = schedule;
  const marker = { scheduledTransactionId: schedule.id };

  if (schedule.transferAccount) {
    await createTransferPair(tx, {
      budgetId,
      actorId,
      fromAccountId: accountId,
      fromOnBudget: schedule.account.onBudget,
      other: schedule.transferAccount,
      date,
      amount,
      memo,
      categoryId,
      linkTransactionId: null,
      auditExtra: marker,
    });
  } else {
    const payeeId = schedule.payeeId;
    await auditedCreate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      actorId,
      apply: () =>
        tx.transaction.create({
          data: { accountId, payeeId, categoryId, date, amount, memo },
        }),
      entityId: (t) => t.id,
      fields: () => ({ accountId, payeeId, categoryId, date, amount, memo, ...marker }),
    });
    await applyBalanceDelta(tx, accountId, amount);
  }

  await recordAuditEntry(tx, {
    budgetId,
    entityType: "SCHEDULED_TRANSACTION",
    entityId: schedule.id,
    action,
    actorId,
    changes: diffFields({ nextDate: expected }, { nextDate: next }),
  });
  return true;
}

/** Occurrences entered per database transaction. Small enough that a long
 * catch-up never runs into the interactive transaction's timeout. */
export const ENTRY_BATCH_SIZE = 25;

/**
 * Enters every occurrence of one schedule that's due by `today`, oldest
 * first, committing every ENTRY_BATCH_SIZE occurrences. A catch-up cut
 * short (a timeout, a crash) keeps what it committed, since each batch
 * leaves the schedule's next date past what it entered; the next load
 * carries on from there. Stops early, without error, if another request
 * got there first.
 */
async function enterDueForSchedule(schedule: ScheduleForEntry, today: Date): Promise<number> {
  const { due, next } = dueOccurrences(schedule, today);
  let entered = 0;
  for (let start = 0; start < due.length; start += ENTRY_BATCH_SIZE) {
    const batch = due.slice(start, start + ENTRY_BATCH_SIZE);
    const done = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const date of batch) {
        const ok = await enterOccurrence(tx, {
          schedule,
          date,
          expected: date,
          next: due[start + count + 1] ?? next,
          actorId: schedule.createdById,
        });
        if (!ok) break;
        count += 1;
      }
      return count;
    });
    entered += done;
    if (done < batch.length) break;
  }
  return entered;
}

/**
 * Enters every Scheduled Transaction occurrence in `budgetId` dated today
 * (UTC) or earlier (ADR 0015). Every page that shows the Budget's money
 * calls this before reading it, so a due schedule is always entered by
 * the time anyone sees a balance. Safe to call concurrently.
 *
 * One schedule failing (say, a category that no longer fits a Transfer)
 * is logged and left due rather than breaking the page; the rest are
 * still entered.
 */
export async function enterDueScheduledTransactions(
  budgetId: string,
  today: Date = todayUTC(),
): Promise<number> {
  const schedules = await prisma.scheduledTransaction.findMany({
    where: { budgetId, nextDate: { lte: today } },
    orderBy: { nextDate: "asc" },
    select: scheduleForEntrySelect,
  });

  let entered = 0;
  for (const schedule of schedules) {
    try {
      entered += await enterDueForSchedule(schedule, today);
    } catch (error) {
      console.error(`Could not enter scheduled transaction ${schedule.id}`, error);
    }
  }
  // ADR 0051: a loan's monthly interest and escrow are due the same way,
  // before anything reads a balance.
  try {
    await enterDueLoanCharges(budgetId, today);
  } catch (error) {
    console.error(`Could not add loan interest for budget ${budgetId}`, error);
  }
  return entered;
}

/**
 * Deletes an account's schedules and the Transfer schedules that target
 * it, each audited under `actorId` (ADR 0015). Closing an account calls
 * this, so nothing is ever entered into a closed account.
 */
export async function deleteSchedulesTouchingAccount(
  tx: Tx,
  { budgetId, actorId, accountId }: { budgetId: string; actorId: string; accountId: string },
): Promise<void> {
  const schedules = await tx.scheduledTransaction.findMany({
    where: { OR: [{ accountId }, { transferAccountId: accountId }] },
    select: {
      id: true,
      accountId: true,
      transferAccountId: true,
      payeeId: true,
      categoryId: true,
      amount: true,
      memo: true,
      frequency: true,
      nextDate: true,
    },
  });
  if (schedules.length === 0) return;
  await tx.scheduledTransaction.deleteMany({
    where: { id: { in: schedules.map((s) => s.id) } },
  });
  await recordAuditEntries(
    tx,
    schedules.map(({ id, ...before }) => ({
      budgetId,
      entityType: "SCHEDULED_TRANSACTION" as const,
      entityId: id,
      action: "deleted",
      actorId,
      changes: diffFields(before, {}),
    })),
  );
}
