"use server";

import { revalidatePath } from "next/cache";
import type { Prisma, ScheduleFrequency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  requireAccountAccess,
  requireScheduledTransactionAccess,
} from "@/lib/authorization";
import { auditedCreate, auditedDelete, auditedUpdate, diffFields, recordAuditEntry } from "@/lib/audit";
import { numberToMilliunits } from "@/lib/money";
import {
  firstDateError,
  occurrenceAfter,
  parseISODateUTC,
  parseScheduleFrequency,
  todayUTC,
} from "@/lib/scheduleOccurrences";
import { assertCategoryUsable } from "@/lib/systemCategories";
import { parseTransferPayeeName, transferCategoryError } from "@/lib/transfers";
import { findOrCreatePayee } from "./ledger";
import { resolveTransferTarget } from "./transfers";
import { advanceSchedule, enterOccurrence, scheduleForEntrySelect } from "./scheduledEntry";

type Tx = Prisma.TransactionClient;

/** The fields a schedule's audit entries diff. */
const scheduleSnapshotSelect = {
  accountId: true,
  payeeId: true,
  transferAccountId: true,
  categoryId: true,
  amount: true,
  memo: true,
  frequency: true,
  anchorDate: true,
  nextDate: true,
} as const satisfies Prisma.ScheduledTransactionSelect;

/**
 * Server actions for Scheduled Transactions (#243 / ADR 0015). Kept apart
 * from actions.ts: only Enter now touches a balance, and it does so through
 * the shared entry path in scheduledEntry.ts.
 */

/** A schedule's own register and /accounts/all show it. A Transfer
 * schedule also shows in the other account. Only entering moves money, so
 * only that revalidates /budget. */
function revalidateSchedulePaths(
  accountIds: (string | null)[],
  { budget = false }: { budget?: boolean } = {},
): void {
  for (const id of accountIds) {
    if (id) revalidatePath(`/accounts/${id}`);
  }
  revalidatePath("/accounts/all");
  if (budget) {
    revalidatePath("/accounts");
    revalidatePath("/budget");
  }
}

type ScheduleInput = {
  date: Date;
  frequency: ScheduleFrequency;
  payeeName: string;
  categoryId: string | null;
  memo: string | null;
  amount: number;
};

/** A trimmed form field, "" when absent. */
function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function parseScheduleInput(formData: FormData): ScheduleInput {
  const date = parseISODateUTC(field(formData, "date"));
  if (!date) throw new Error("Date is required");
  const frequency = parseScheduleFrequency(formData.get("frequency"));
  if (!frequency) throw new Error("Choose how often it repeats");
  return {
    date,
    frequency,
    payeeName: field(formData, "payeeName"),
    categoryId: field(formData, "categoryId") || null,
    memo: field(formData, "memo") || null,
    amount: numberToMilliunits(Number(formData.get("amount")) || 0),
  };
}

/** The required `key` field (an id), or a "<key> is required" error. */
function requiredId(formData: FormData, key: string): string {
  const value = field(formData, key);
  if (!value) throw new Error(`${key} is required`);
  return value;
}

/**
 * The payee, Transfer target and category a schedule stores, checked with
 * the same rules a transaction on that account would get: a
 * "Transfer: <account>" payee makes it a Transfer schedule (ADR 0007's
 * category rule applies), anything else is an ordinary payee.
 */
async function resolveScheduleTargets(
  tx: Tx,
  {
    budgetId,
    accountId,
    actorId,
    payeeName,
    categoryId,
  }: { budgetId: string; accountId: string; actorId: string; payeeName: string; categoryId: string | null },
): Promise<{ payeeId: string | null; transferAccountId: string | null; categoryId: string | null }> {
  const account = await tx.account.findUniqueOrThrow({
    where: { id: accountId },
    select: { onBudget: true, closed: true },
  });
  if (account.closed) throw new Error("A closed account can't have scheduled transactions");

  if (parseTransferPayeeName(payeeName)) {
    const transferAccountId = await resolveTransferSchedule(tx, {
      budgetId,
      accountId,
      accountOnBudget: account.onBudget,
      payeeName,
      categoryId,
    });
    return { payeeId: null, transferAccountId, categoryId };
  }

  await assertCategoryUsable(tx, categoryId, { budgetId, accountId });
  const payeeId = payeeName ? await findOrCreatePayee(tx, budgetId, payeeName, actorId) : null;
  return { payeeId, transferAccountId: null, categoryId };
}

/** The target of a "Transfer: <account>" schedule, after ADR 0007's
 * category rule: on ↔ on and off ↔ off take none, on ↔ off needs one, which
 * goes on the on-budget side when an occurrence is entered. */
async function resolveTransferSchedule(
  tx: Tx,
  {
    budgetId,
    accountId,
    accountOnBudget,
    payeeName,
    categoryId,
  }: { budgetId: string; accountId: string; accountOnBudget: boolean; payeeName: string; categoryId: string | null },
): Promise<string> {
  const other = await resolveTransferTarget(tx, budgetId, accountId, payeeName);
  if (!other) throw new Error("Transfer account not found");
  const needsCategory = accountOnBudget !== other.onBudget;
  const error = transferCategoryError(needsCategory ? "required" : "none", categoryId);
  if (error) throw new Error(error);
  if (categoryId) {
    await assertCategoryUsable(tx, categoryId, {
      budgetId,
      accountId: accountOnBudget ? accountId : other.id,
    });
  }
  return other.id;
}

/** Creates a Scheduled Transaction. Its first date can't be in the past;
 * one dated today is entered as soon as a page reloads (ADR 0015). */
export async function createScheduledTransaction(formData: FormData): Promise<void> {
  const accountId = requiredId(formData, "accountId");
  const input = parseScheduleInput(formData);
  const dateError = firstDateError(input.date, todayUTC());
  if (dateError) throw new Error(dateError);

  const { user, budgetId } = await requireAccountAccess(accountId);

  const transferAccountId = await prisma.$transaction(async (tx) => {
    const targets = await resolveScheduleTargets(tx, {
      budgetId,
      accountId,
      actorId: user.id,
      payeeName: input.payeeName,
      categoryId: input.categoryId,
    });
    const fields = {
      accountId,
      ...targets,
      amount: input.amount,
      memo: input.memo,
      frequency: input.frequency,
      anchorDate: input.date,
      nextDate: input.date,
    };
    await auditedCreate({
      tx,
      budgetId,
      entityType: "SCHEDULED_TRANSACTION",
      actorId: user.id,
      apply: () =>
        tx.scheduledTransaction.create({
          data: { budgetId, createdById: user.id, ...fields },
        }),
      entityId: (s) => s.id,
      fields: () => fields,
    });
    return targets.transferAccountId;
  });

  revalidateSchedulePaths([accountId, transferAccountId]);
}

/**
 * Edits a schedule: every future occurrence changes, and transactions
 * already entered from it don't. Changing the date or the frequency
 * re-anchors the schedule on the date given; otherwise the anchor stays,
 * so a Jan 31 monthly schedule keeps landing on month ends.
 */
export async function updateScheduledTransaction(formData: FormData): Promise<void> {
  const scheduleId = requiredId(formData, "scheduleId");
  const input = parseScheduleInput(formData);
  const { user, budgetId } = await requireScheduledTransactionAccess(scheduleId);

  const accountIds = await prisma.$transaction(async (tx) => {
    const before = await tx.scheduledTransaction.findUniqueOrThrow({
      where: { id: scheduleId },
      select: scheduleSnapshotSelect,
    });
    const reanchor =
      input.date.getTime() !== before.nextDate.getTime() || input.frequency !== before.frequency;
    if (reanchor) {
      const dateError = firstDateError(input.date, todayUTC());
      if (dateError) throw new Error(dateError);
    }
    const targets = await resolveScheduleTargets(tx, {
      budgetId,
      accountId: before.accountId,
      actorId: user.id,
      payeeName: input.payeeName,
      categoryId: input.categoryId,
    });
    const after = {
      ...targets,
      amount: input.amount,
      memo: input.memo,
      frequency: input.frequency,
      ...(reanchor ? { anchorDate: input.date, nextDate: input.date } : {}),
    };
    await auditedUpdate({
      tx,
      budgetId,
      entityType: "SCHEDULED_TRANSACTION",
      entityId: scheduleId,
      actorId: user.id,
      // Only the fields being written, so an untouched anchor doesn't read
      // as cleared.
      before: Object.fromEntries(
        Object.keys(after).map((key) => [key, before[key as keyof typeof before]]),
      ),
      after,
      apply: () => tx.scheduledTransaction.update({ where: { id: scheduleId }, data: after }),
    });
    return [before.accountId, before.transferAccountId, targets.transferAccountId];
  });

  revalidateSchedulePaths(accountIds);
}

async function loadScheduleForAction(tx: Tx, scheduleId: string) {
  return tx.scheduledTransaction.findUniqueOrThrow({
    where: { id: scheduleId },
    select: { ...scheduleForEntrySelect, transferAccountId: true },
  });
}

/** Skips the next occurrence without entering it. A Once schedule is
 * deleted. */
export async function skipScheduledTransaction(formData: FormData): Promise<void> {
  const scheduleId = requiredId(formData, "scheduleId");
  const { user, budgetId } = await requireScheduledTransactionAccess(scheduleId);

  const schedule = await prisma.$transaction(async (tx) => {
    const s = await loadScheduleForAction(tx, scheduleId);
    const next = occurrenceAfter(s.anchorDate, s.frequency, s.nextDate);
    if (!(await advanceSchedule(tx, scheduleId, s.nextDate, next))) throw new Error("This scheduled transaction just changed. Reload and try again.");
    await recordAuditEntry(tx, {
      budgetId,
      entityType: "SCHEDULED_TRANSACTION",
      entityId: scheduleId,
      action: "skipped",
      actorId: user.id,
      changes: diffFields({ nextDate: s.nextDate }, { nextDate: next }),
    });
    return s;
  });

  revalidateSchedulePaths([schedule.accountId, schedule.transferAccountId]);
}

/**
 * Enters the next occurrence now, dated today rather than its scheduled
 * date, because the money moved today (ADR 0015). The schedule advances
 * past the occurrence it replaced; a Once schedule is deleted.
 */
export async function enterScheduledTransactionNow(formData: FormData): Promise<void> {
  const scheduleId = requiredId(formData, "scheduleId");
  const { user } = await requireScheduledTransactionAccess(scheduleId);

  const schedule = await prisma.$transaction(async (tx) => {
    const s = await loadScheduleForAction(tx, scheduleId);
    const entered = await enterOccurrence(tx, {
      schedule: s,
      date: todayUTC(),
      expected: s.nextDate,
      next: occurrenceAfter(s.anchorDate, s.frequency, s.nextDate),
      actorId: user.id,
      action: "entered now",
    });
    if (!entered) throw new Error("This scheduled transaction just changed. Reload and try again.");
    return s;
  });

  revalidateSchedulePaths([schedule.accountId, schedule.transferAccountId], { budget: true });
}

/** Deletes a schedule. Transactions already entered from it stay. */
export async function deleteScheduledTransaction(formData: FormData): Promise<void> {
  const scheduleId = requiredId(formData, "scheduleId");
  const { user, budgetId } = await requireScheduledTransactionAccess(scheduleId);

  const before = await prisma.$transaction(async (tx) => {
    const snapshot = await tx.scheduledTransaction.findUniqueOrThrow({
      where: { id: scheduleId },
      select: scheduleSnapshotSelect,
    });
    await auditedDelete({
      tx,
      budgetId,
      entityType: "SCHEDULED_TRANSACTION",
      entityId: scheduleId,
      actorId: user.id,
      before: snapshot,
      apply: () => tx.scheduledTransaction.delete({ where: { id: scheduleId } }),
    });
    return snapshot;
  });

  revalidateSchedulePaths([before.accountId, before.transferAccountId]);
}
