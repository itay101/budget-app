import { randomBytes } from "node:crypto";
import type {
  AccountType,
  CategoryGroupSystemKind,
  CategorySystemKind,
  FlagColor,
  PayeeRenameRuleKind,
  Prisma,
  ScheduleFrequency,
  TargetCadence,
  TargetKind,
} from "@prisma/client";
import { diffFields, recordAuditEntry } from "@/lib/audit";
import { DEFAULT_LOCALE, type Locale } from "@/lib/locale";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { startingBalanceCategoryId } from "@/lib/paymentCategories";

/**
 * Fresh Start (ADR 0030), following YNAB's: a new Budget that keeps the
 * old one's setup (category groups and categories, targets, Expected
 * Income, payees and their rename rules, flag names, Scheduled
 * Transactions and open accounts) and none of its history (no
 * transactions, no assigned amounts). Each copied account starts with a
 * zero Starting Balance dated today, as YNAB does for an account with no
 * bank connection, for the Owner to edit to the bank's balance. The old
 * Budget is kept, renamed with "Archived" and today's date, and stops
 * holding its currency, so the new Budget can take the same one.
 */

/** The word an archived Budget's name gets, in the Owner's Locale. */
const ARCHIVED_LABELS: Record<Locale, string> = {
  en: "Archived",
  he: "בארכיון",
};

/** The memo createAccount gives a Starting Balance; copied so the rows match. */
const STARTING_BALANCE_MEMO = "Starting balance";

/** "Home (Archived 2026-12-26)": the name the old Budget keeps after a Fresh Start. */
export function archivedBudgetName(name: string, day: Date, locale: Locale = DEFAULT_LOCALE): string {
  const label = ARCHIVED_LABELS[locale] ?? ARCHIVED_LABELS[DEFAULT_LOCALE];
  return `${name} (${label} ${day.toISOString().slice(0, 10)})`;
}

/**
 * The effective-from-month rows (CategoryTarget, ExpectedIncome: ADR 0011,
 * ADR 0017) a new Budget needs to read the same as the old one from
 * `month` on: the row in effect at `month`, moved to start at `month`,
 * then every row that starts later. The row in effect is left out when it
 * clears the value (`isCleared`), since a new Budget has nothing to clear.
 */
export function carryFromMonth<T extends { startMonth: Date }>(
  rows: readonly T[],
  month: Date,
  isCleared: (row: T) => boolean,
): T[] {
  const sorted = [...rows].sort((a, b) => a.startMonth.getTime() - b.startMonth.getTime());
  const inEffect = sorted.filter((row) => row.startMonth.getTime() <= month.getTime()).at(-1);
  const later = sorted.filter((row) => row.startMonth.getTime() > month.getTime());
  const carried = inEffect && !isCleared(inEffect) ? [{ ...inEffect, startMonth: month }] : [];
  return [...carried, ...later];
}

/** A new row id. Ids are cuid-shaped text elsewhere (READY_TO_ASSIGN relies
 * on that), so this keeps the shape: a leading "c", then lowercase base 36. */
export function newRowId(): string {
  const time = Date.now().toString(36);
  const random = BigInt(`0x${randomBytes(10).toString("hex")}`).toString(36);
  return `c${time}${random}`.slice(0, 25).padEnd(25, "0");
}

export interface FreshStartSource {
  groups: {
    id: string;
    name: string;
    sortOrder: number;
    systemKind: CategoryGroupSystemKind | null;
    categories: {
      id: string;
      name: string;
      sortOrder: number;
      hidden: boolean;
      systemKind: CategorySystemKind | null;
      paymentForAccountId: string | null;
      targets: {
        startMonth: Date;
        kind: TargetKind;
        cadence: TargetCadence | null;
        amount: number;
        weekday: number | null;
        dueDay: number | null;
        dueDate: Date | null;
        repeatMonths: number | null;
      }[];
    }[];
  }[];
  /** Open accounts only: a closed account doesn't come across. */
  accounts: { id: string; name: string; type: AccountType; onBudget: boolean }[];
  payees: { id: string; name: string; hidden: boolean }[];
  renameRules: { payeeId: string; kind: PayeeRenameRuleKind; text: string }[];
  flagNames: { color: FlagColor; name: string }[];
  expectedIncomes: { startMonth: Date; amount: number | null }[];
  schedules: {
    accountId: string;
    transferAccountId: string | null;
    payeeId: string | null;
    categoryId: string | null;
    amount: number;
    memo: string | null;
    frequency: ScheduleFrequency;
    anchorDate: Date;
    nextDate: Date;
    createdById: string;
  }[];
}

export interface FreshStartPlan {
  groups: Prisma.CategoryGroupCreateManyInput[];
  categories: Prisma.CategoryCreateManyInput[];
  targets: Prisma.CategoryTargetCreateManyInput[];
  accounts: Prisma.AccountCreateManyInput[];
  payees: Prisma.PayeeCreateManyInput[];
  renameRules: Prisma.PayeeRenameRuleCreateManyInput[];
  flagNames: Prisma.BudgetFlagNameCreateManyInput[];
  expectedIncomes: Prisma.ExpectedIncomeCreateManyInput[];
  startingBalances: Prisma.TransactionCreateManyInput[];
  schedules: Prisma.ScheduledTransactionCreateManyInput[];
}

/**
 * Every row the new Budget starts with, from the old Budget's setup. Pure:
 * `newId` gives each row its id up front, so rows can point at each other
 * before anything is written. A Payment Category, or a schedule, that
 * belongs to an account that doesn't come across is left out, and so is a
 * Credit Card Payments group left with no categories.
 */
export function planFreshStart(
  source: FreshStartSource,
  {
    budgetId,
    month,
    today,
    newId = newRowId,
  }: { budgetId: string; month: Date; today: Date; newId?: () => string },
): FreshStartPlan {
  const accountIds = new Map(source.accounts.map((a) => [a.id, newId()]));
  const categoryIds = new Map<string, string>();
  const payeeIds = new Map(source.payees.map((p) => [p.id, newId()]));

  const accounts: Prisma.AccountCreateManyInput[] = source.accounts.map((a) => ({
    id: accountIds.get(a.id)!,
    budgetId,
    name: a.name,
    type: a.type,
    onBudget: a.onBudget,
    balance: 0,
  }));

  const groups: Prisma.CategoryGroupCreateManyInput[] = [];
  const categories: Prisma.CategoryCreateManyInput[] = [];
  const targets: Prisma.CategoryTargetCreateManyInput[] = [];
  for (const group of source.groups) {
    const kept = group.categories.filter(
      (c) => c.paymentForAccountId === null || accountIds.has(c.paymentForAccountId),
    );
    if (group.systemKind === "CREDIT_CARD_PAYMENTS" && kept.length === 0) continue;
    const groupId = newId();
    groups.push({
      id: groupId,
      budgetId,
      name: group.name,
      sortOrder: group.sortOrder,
      systemKind: group.systemKind,
    });
    for (const category of kept) {
      const categoryId = newId();
      categoryIds.set(category.id, categoryId);
      categories.push({
        id: categoryId,
        categoryGroupId: groupId,
        name: category.name,
        sortOrder: category.sortOrder,
        hidden: category.hidden,
        systemKind: category.systemKind,
        paymentForAccountId: category.paymentForAccountId
          ? accountIds.get(category.paymentForAccountId)!
          : null,
      });
      for (const target of carryFromMonth(category.targets, month, (t) => t.kind === "NONE")) {
        targets.push({ ...target, id: newId(), categoryId });
      }
    }
  }

  const readyToAssign = source.groups
    .flatMap((g) => g.categories)
    .find((c) => c.systemKind === "READY_TO_ASSIGN");
  if (!readyToAssign) {
    throw new Error("A Budget always has an Inflow: Ready to Assign category");
  }
  const readyToAssignId = categoryIds.get(readyToAssign.id)!;

  const payees: Prisma.PayeeCreateManyInput[] = source.payees.map((p) => ({
    id: payeeIds.get(p.id)!,
    budgetId,
    name: p.name,
    hidden: p.hidden,
  }));
  let startingBalancePayee = payees.find((p) => p.name === STARTING_BALANCE_PAYEE);
  if (!startingBalancePayee) {
    startingBalancePayee = { id: newId(), budgetId, name: STARTING_BALANCE_PAYEE, hidden: false };
    payees.push(startingBalancePayee);
  }

  const startingBalances: Prisma.TransactionCreateManyInput[] = source.accounts.map((a) => ({
    id: newId(),
    accountId: accountIds.get(a.id)!,
    payeeId: startingBalancePayee.id,
    // Like createAccount: an on-budget Starting Balance is Ready to Assign
    // income (ADR 0008). Off-budget rows carry no category (ADR 0007).
    categoryId: a.onBudget ? startingBalanceCategoryId(a.type, 0, readyToAssignId) : null,
    date: today,
    amount: 0,
    memo: STARTING_BALANCE_MEMO,
    cleared: "RECONCILED",
  }));

  const schedules: Prisma.ScheduledTransactionCreateManyInput[] = source.schedules
    .filter(
      (s) =>
        accountIds.has(s.accountId) &&
        (s.transferAccountId === null || accountIds.has(s.transferAccountId)),
    )
    .map((s) => ({
      id: newId(),
      budgetId,
      accountId: accountIds.get(s.accountId)!,
      transferAccountId: s.transferAccountId ? accountIds.get(s.transferAccountId)! : null,
      payeeId: s.payeeId ? (payeeIds.get(s.payeeId) ?? null) : null,
      categoryId: s.categoryId ? (categoryIds.get(s.categoryId) ?? null) : null,
      amount: s.amount,
      memo: s.memo,
      frequency: s.frequency,
      anchorDate: s.anchorDate,
      nextDate: s.nextDate,
      createdById: s.createdById,
    }));

  return {
    groups,
    categories,
    targets,
    accounts,
    payees,
    renameRules: source.renameRules
      .filter((r) => payeeIds.has(r.payeeId))
      .map((r) => ({ id: newId(), budgetId, payeeId: payeeIds.get(r.payeeId)!, kind: r.kind, text: r.text })),
    flagNames: source.flagNames.map((f) => ({ budgetId, color: f.color, name: f.name })),
    expectedIncomes: carryFromMonth(source.expectedIncomes, month, (e) => e.amount === null).map((e) => ({
      id: newId(),
      budgetId,
      startMonth: e.startMonth,
      amount: e.amount,
    })),
    startingBalances,
    schedules,
  };
}

/** Reads what planFreshStart copies from a Budget. */
async function loadFreshStartSource(
  tx: Prisma.TransactionClient,
  budgetId: string,
): Promise<FreshStartSource> {
  const [groups, accounts, payees, renameRules, flagNames, expectedIncomes, schedules] =
    await Promise.all([
      tx.categoryGroup.findMany({
        where: { budgetId },
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          name: true,
          sortOrder: true,
          systemKind: true,
          categories: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              name: true,
              sortOrder: true,
              hidden: true,
              systemKind: true,
              paymentForAccountId: true,
              targets: {
                select: {
                  startMonth: true,
                  kind: true,
                  cadence: true,
                  amount: true,
                  weekday: true,
                  dueDay: true,
                  dueDate: true,
                  repeatMonths: true,
                },
              },
            },
          },
        },
      }),
      tx.account.findMany({
        where: { budgetId, closed: false },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, type: true, onBudget: true },
      }),
      tx.payee.findMany({ where: { budgetId }, select: { id: true, name: true, hidden: true } }),
      tx.payeeRenameRule.findMany({
        where: { budgetId },
        orderBy: { createdAt: "asc" },
        select: { payeeId: true, kind: true, text: true },
      }),
      tx.budgetFlagName.findMany({ where: { budgetId }, select: { color: true, name: true } }),
      tx.expectedIncome.findMany({ where: { budgetId }, select: { startMonth: true, amount: true } }),
      tx.scheduledTransaction.findMany({
        where: { budgetId },
        orderBy: { createdAt: "asc" },
        select: {
          accountId: true,
          transferAccountId: true,
          payeeId: true,
          categoryId: true,
          amount: true,
          memo: true,
          frequency: true,
          anchorDate: true,
          nextDate: true,
          createdById: true,
        },
      }),
    ]);
  return { groups, accounts, payees, renameRules, flagNames, expectedIncomes, schedules };
}

/**
 * Makes the Fresh Start on the caller's `tx`: archives the old Budget,
 * creates the new one from planFreshStart, gives it the old one's
 * Collaborators, pending Invites and default-Budget marks, and moves the
 * Scheduled Transactions across, so the archive stops changing. The caller
 * has already entered the old Budget's due schedules (ADR 0015), so
 * nothing due is lost. Returns the new Budget.
 *
 * Audited as one BUDGET entry on each side (ADR 0002): "archived" on the
 * old Budget and "fresh start" on the new one, naming each other, rather
 * than a "created" entry per copied row.
 */
export async function makeFreshStart(
  tx: Prisma.TransactionClient,
  {
    budget,
    name,
    actorId,
    locale,
    now = new Date(),
    month,
    today,
  }: {
    budget: { id: string; name: string; currency: string; ownerId: string };
    name: string;
    actorId: string;
    locale: Locale;
    now?: Date;
    month: Date;
    today: Date;
  },
) {
  const source = await loadFreshStartSource(tx, budget.id);
  const archivedName = archivedBudgetName(budget.name, now, locale);

  // Archive first: the old Budget has to give up its currency before the
  // new one can take it (the partial unique index, ADR 0030).
  await tx.budget.update({
    where: { id: budget.id },
    data: { name: archivedName, archivedAt: now },
  });
  const created = await tx.budget.create({
    data: { name, currency: budget.currency, ownerId: budget.ownerId },
  });

  const plan = planFreshStart(source, { budgetId: created.id, month, today });
  await tx.account.createMany({ data: plan.accounts });
  await tx.categoryGroup.createMany({ data: plan.groups });
  await tx.category.createMany({ data: plan.categories });
  await tx.categoryTarget.createMany({ data: plan.targets });
  await tx.payee.createMany({ data: plan.payees });
  await tx.payeeRenameRule.createMany({ data: plan.renameRules });
  await tx.budgetFlagName.createMany({ data: plan.flagNames });
  await tx.expectedIncome.createMany({ data: plan.expectedIncomes });
  await tx.transaction.createMany({ data: plan.startingBalances });
  await tx.scheduledTransaction.createMany({ data: plan.schedules });
  await tx.scheduledTransaction.deleteMany({ where: { budgetId: budget.id } });

  const memberships = await tx.budgetMembership.findMany({
    where: { budgetId: budget.id },
    select: { userId: true },
  });
  await tx.budgetMembership.createMany({
    data: memberships.map((m) => ({ budgetId: created.id, userId: m.userId })),
  });
  await tx.invite.updateMany({ where: { budgetId: budget.id }, data: { budgetId: created.id } });
  await tx.user.updateMany({
    where: { defaultBudgetId: budget.id },
    data: { defaultBudgetId: created.id },
  });

  await recordAuditEntry(tx, {
    budgetId: budget.id,
    entityType: "BUDGET",
    entityId: budget.id,
    action: "archived",
    actorId,
    changes: diffFields(
      { name: budget.name, archivedAt: null, freshStartInto: null },
      { name: archivedName, archivedAt: now, freshStartInto: created.id },
    ),
  });
  await recordAuditEntry(tx, {
    budgetId: created.id,
    entityType: "BUDGET",
    entityId: created.id,
    action: "fresh start",
    actorId,
    changes: diffFields(
      {},
      { name, currency: budget.currency, ownerId: budget.ownerId, freshStartOf: budget.id },
    ),
  });

  return created;
}
