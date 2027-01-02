import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import type { AutoAssignCategory, AutoAssignHistory } from "@/lib/autoAssign";
import {
  effectiveTarget,
  needFor,
  nextDue,
  overfundedBy,
  planTotals,
  targetStatus,
  type PlanTotals,
  type Target,
  type TargetNeed,
  type TargetRow,
  type TargetStatus,
} from "@/lib/targets";
import type { TargetHistoryEntry } from "@/lib/targetDisplay";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { accessibleBudgetWhere } from "@/lib/authorization";
import { auditedUpdate, diffFields, recordAuditEntry } from "@/lib/audit";
import { seedCategoryGroups } from "@/lib/defaultCategories";
import { deleteSummary, type CategoryDeleteInfo } from "@/lib/categoryMerge";
import { getBudgetTemplate } from "@/lib/budgetTemplates";
import { localizeTemplateGroups } from "@/lib/budgetTemplateTranslations";
import { DEFAULT_LOCALE, type Locale } from "@/lib/locale";
import { seedCreditCardInterest, seedSystemCategories } from "@/lib/systemCategories";
import {
  nextMonthWarning,
  readyToAssignFor,
  rollForward,
  type MonthlyTotals,
  type NextMonthWarning,
  type NextMonthWarningCategory,
  type ReadyToAssignBreakdown,
} from "@/lib/readyToAssign";
import {
  deriveCreditCardMonths,
  foldActivityRows,
  minorUnitMilliunits,
  type ActivityRow,
  type CategoryMonthFigures,
} from "@/lib/creditCardMath";
import { inCreditEffects, type CardRow, type CardRowKind } from "@/lib/cardInCredit";
import { isDebtAccountType } from "@/lib/accountTypes";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import {
  addMonths,
  currentBudgetMonth,
  formatBudgetMonth,
  isInRange,
  monthDateRange,
  navigableRange,
  parseBudgetMonth,
  type BudgetMonthRange,
} from "@/lib/budgetMonth";
import { UNCATEGORIZED, transactionFiltersWhere } from "@/lib/transactionFilters";
import { allAccountsTransactionWhere, splitScopeWhere } from "@/lib/transactionsView";
import { showUncategorizedRow } from "@/lib/uncategorizedRow";
import { cardBalanceNeed, cardOwed } from "@/lib/cardPayments";
import { monthSummaryFor, nextMonthCostToBeMe, type MonthSummary } from "@/lib/monthSummary";
import { effectiveExpectedIncome } from "@/lib/expectedIncome";
import { UserError } from "@/lib/userError";

/**
 * This app supports multiple budgets per user — one per currency (see
 * src/app/budgets/actions.ts) — so a user can keep, say, a "Personal" USD
 * budget and a "Travel" EUR budget side by side, and can be shared with
 * Collaborators (see CONTEXT.md). Which one is "current" is tracked in
 * this cookie rather than the URL.
 */
export const CURRENT_BUDGET_COOKIE = "budgetId";

/** Where a User with no accessible Budget is sent to make their first one (#331). */
export const FIRST_BUDGET_PATH = "/start";

/**
 * The budget every page renders against, scoped to the signed-in user
 * (owner or collaborator — see src/lib/authorization.ts). Tries, in order:
 *
 * 1. the cookie set by switchBudget/createBudget,
 * 2. the user's default Budget (`User.defaultBudgetId`, #189), which is
 *    what someone lands on after signing out or on a new device,
 * 3. their oldest accessible budget,
 * 4. none: a User with no accessible Budget (brand new, or one who left
 *    or lost every Budget they had) is sent to /start, which asks their
 *    language and currency and makes their first Budget (#331,
 *    src/lib/firstBudget.ts). Nothing is made silently any more.
 *
 * A User the App Admin started over (`User.startOverAt`, ADR 0037) goes
 * to /start before any of these, until they answer it again.
 *
 * Step 3 skips a Fresh Start's archive while a budget that isn't one
 * exists (ADR 0030), so an archive is only landed on when it's all that's
 * left. Steps 1 and 2 only count while that budget is still accessible and not
 * deleted. Otherwise they fall through silently. A lost default is left
 * in place rather than cleared, so regaining access restores it.
 */
/** Budgets that aren't Fresh Start archives first (ADR 0030), then oldest first. */
export const OLDEST_ACTIVE_FIRST: Prisma.BudgetOrderByWithRelationInput[] = [
  { archivedAt: { sort: "asc", nulls: "first" } },
  { createdAt: "asc" },
];

export async function getCurrentBudget() {
  const user = await getCurrentUser();
  // Started over by the App Admin (#362, ADR 0037): the start question
  // comes first, whatever Budgets are still in reach.
  if (user.startOverAt) redirect(FIRST_BUDGET_PATH);
  const where = accessibleBudgetWhere(user.id);
  const selectedId = (await cookies()).get(CURRENT_BUDGET_COOKIE)?.value;

  for (const id of new Set([selectedId, user.defaultBudgetId])) {
    if (!id) continue;
    const preferred = await prisma.budget.findFirst({
      where: { id, deleted: false, ...where },
    });
    if (preferred) return preferred;
  }

  const first = await prisma.budget.findFirst({
    where: { deleted: false, ...where },
    orderBy: OLDEST_ACTIVE_FIRST,
  });
  if (first) return first;

  redirect(FIRST_BUDGET_PATH);
}

/**
 * Creates a Budget with its creation AuditEntry (ADR 0002) and seeds it
 * with its system Inflow: Ready to Assign category (ADR 0008), then the
 * chosen BudgetTemplate's category groups (#212), all on the
 * caller's `tx` so they commit or roll back together. Every path that
 * opens a new budget goes through here: createBudget and
 * createFirstBudget (src/lib/firstBudget.ts). Category names are seeded
 * in `locale` (#199), English unless given. Throws on an unknown
 * `templateId` before writing anything.
 */
export async function createBudgetFromTemplate(
  tx: Prisma.TransactionClient,
  {
    name,
    currency,
    ownerId,
    templateId,
    locale = DEFAULT_LOCALE,
  }: { name: string; currency: string; ownerId: string; templateId: string; locale?: Locale },
) {
  const template = getBudgetTemplate(templateId);
  if (!template) {
    throw new Error(`Unknown budget template: ${templateId}`);
  }
  const created = await tx.budget.create({ data: { name, currency, ownerId } });
  await recordAuditEntry(tx, {
    budgetId: created.id,
    entityType: "BUDGET",
    entityId: created.id,
    action: "created",
    actorId: ownerId,
    changes: diffFields({}, { name, currency, ownerId }),
  });
  await seedSystemCategories(tx, { budgetId: created.id, actorId: ownerId });
  await seedCreditCardInterest(tx, { budgetId: created.id, actorId: ownerId });
  await seedCategoryGroups(tx, {
    budgetId: created.id,
    actorId: ownerId,
    groups: localizeTemplateGroups(template.groups, locale),
  });
  return created;
}

export type BudgetSummary = {
  id: string;
  name: string;
  currency: string;
  /** Whether the signed-in user is this Budget's Owner (vs. a Collaborator). */
  isOwner: boolean;
  /** The Owner's email — only meaningful for a budget this user doesn't own. */
  ownerEmail: string;
  /** Whether this is the signed-in user's default Budget (#189). */
  isDefault: boolean;
  /** Whether a Fresh Start archived this Budget (ADR 0030). */
  archived: boolean;
  /** Only populated for budgets this user owns — see BudgetSwitcherPopover's
   * inline collaborator management (#76); a Collaborator doesn't get the
   * rest of a Budget's membership list handed to them (BudgetSwitcherList's
   * expanded row renders them via CollaboratorManager, #96). */
  collaborators: { userId: string; email: string }[];
  pendingInvites: { id: string; email: string }[];
};

/** Every non-deleted budget this user can access (owns or collaborates
 * on), for the sidebar's budget switcher — including, for the ones they
 * own, enough of their collaborator/pending-invite state to manage them
 * inline (#76) without a second round trip. */
export async function listBudgets(): Promise<BudgetSummary[]> {
  const user = await getCurrentUser();
  const budgets = await prisma.budget.findMany({
    where: { deleted: false, ...accessibleBudgetWhere(user.id) },
    orderBy: { createdAt: "asc" },
    include: {
      owner: { select: { email: true } },
      memberships: { include: { user: { select: { email: true } } } },
      invites: { select: { id: true, email: true }, orderBy: { createdAt: "asc" } },
    },
  });

  return budgets.map((b) => {
    const isOwner = b.ownerId === user.id;
    return {
      id: b.id,
      name: b.name,
      currency: b.currency,
      isOwner,
      ownerEmail: b.owner.email,
      isDefault: b.id === user.defaultBudgetId,
      archived: Boolean(b.archivedAt),
      collaborators: isOwner
        ? b.memberships.map((m) => ({ userId: m.userId, email: m.user.email }))
        : [],
      pendingInvites: isOwner
        ? b.invites.map((i) => ({ id: i.id, email: i.email }))
        : [],
    };
  });
}

/**
 * Marks a budget deleted and closes its accounts — the core of
 * deleteBudget's explicit, confirmed flow (src/app/budgets/actions.ts)
 * and of account deactivation's automatic one (src/app/auth/actions.ts,
 * ADR 0004): a Budget the deactivating owner holds outright, with no
 * Collaborators, is soft-deleted the same way, just without a
 * "type the name to confirm" step in front of it. Doesn't touch the
 * current-budget cookie or the Budget's pending Invites — callers handle
 * whichever of those apply to them.
 *
 * Writes the BUDGET "deleted" AuditEntry (#75/ADR 0002) itself, atomically
 * with the soft-delete, rather than leaving each caller to duplicate it —
 * `actorId` is the Owner in deleteBudget's explicit flow, or the
 * deactivating Owner themselves in account deactivation's automatic one.
 */
export async function softDeleteBudget(budgetId: string, actorId: string) {
  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "BUDGET",
      entityId: budgetId,
      actorId,
      action: "deleted",
      before: { deleted: false },
      after: { deleted: true },
      apply: async () => {
        await tx.budget.update({ where: { id: budgetId }, data: { deleted: true } });
        await tx.account.updateMany({
          where: { budgetId },
          data: { closed: true },
        });
      },
    }),
  );
}

export type { MonthlyTotals };

export interface CategoryBalance {
  /** Available carried in from the month before: max(0, Available(M-1)). */
  carriedIn: number;
  available: number;
}

/**
 * A category's Available for a Budget Month, by ADR 0009's rollover rule:
 *
 *   Available(M) = max(0, Available(M-1)) + assigned(M) + activity(M)
 *
 * A positive balance carries forward; an overspent (negative) one resets to
 * 0 at the next month, where it comes out of Ready to Assign instead. The
 * fold only visits months that have an assignment or activity: a month with
 * neither just re-applies the max(0, ·), which changes nothing after the
 * first time.
 *
 * Kept pure and in this module, out of the page, so this — the
 * highest-consequence arithmetic in the app — is directly unit testable.
 */
export function balanceFor(
  categoryId: string,
  assignedByMonth: MonthlyTotals,
  activityByMonth: MonthlyTotals,
  month: Date,
): CategoryBalance {
  const target = formatBudgetMonth(month);
  const assigned = assignedByMonth.get(categoryId);
  const activity = activityByMonth.get(categoryId);
  // The fold itself lives in readyToAssign.ts, shared with the Ready to
  // Assign math, which absorbs the overspending it finds.
  const { carriedIn } = rollForward(assigned, activity, target);
  return {
    carriedIn,
    available: carriedIn + (assigned?.get(target) ?? 0) + (activity?.get(target) ?? 0),
  };
}

/**
 * The bits of a category's *this month's* numbers rowFor needs, kept
 * independent of Prisma's `include` shape so callers (and tests) can pass
 * plain objects instead of a full Prisma category.
 */
export interface CategoryMonthActivity {
  id: string;
  name: string;
  /** This month's budgeted amount only — not the running total. */
  budgeted: number;
  /** This month's activity only (sum of this month's transaction amounts). */
  activity: number;
}

export interface CategoryRow extends CategoryMonthActivity, CategoryBalance {}

/**
 * One row of the budget table: this month's budgeted/activity alongside
 * the rolled-over Available and what was carried in (see balanceFor).
 */
export function rowFor(
  category: CategoryMonthActivity,
  assignedByMonth: MonthlyTotals,
  activityByMonth: MonthlyTotals,
  month: Date,
): CategoryRow {
  return {
    id: category.id,
    name: category.name,
    budgeted: category.budgeted,
    activity: category.activity,
    ...balanceFor(category.id, assignedByMonth, activityByMonth, month),
  };
}

function startOfNextMonth(month: Date): Date {
  return addMonths(month, 1);
}

export type CategoryOption = {
  id: string;
  name: string;
  categories: { id: string; name: string; available: number }[];
};

/** A category's Target state for the viewed month (ADR 0011). */
export interface CategoryTargetState {
  target: Target | null;
  /** Every stored target row, newest first, NONE rows as a null target:
   * the editor's history and its "earlier months keep" note (#171). */
  history: TargetHistoryEntry[];
  need: TargetNeed | null;
  snoozed: boolean;
  status: TargetStatus;
}

function historyFor(rows: TargetRow[]): TargetHistoryEntry[] {
  return [...rows]
    .sort((a, b) => b.startMonth.getTime() - a.startMonth.getTime())
    .map(({ startMonth, ...target }) => ({
      startMonth: formatBudgetMonth(startMonth),
      target: target.kind === "NONE" ? null : pickTarget(target),
    }));
}

/** Just the Target fields of a stored row, so Prisma's ids and timestamps
 * don't travel to the client. */
function pickTarget({ kind, cadence, amount, weekday, dueDay, dueDate, repeatMonths, startMonth }: Target): Target {
  return { kind, cadence, amount, weekday, dueDay, dueDate, repeatMonths: repeatMonths ?? null, startMonth };
}

export type BudgetCategoryRow = CategoryRow &
  CategoryTargetState & {
    /** Hidden categories show in their own section, or marked under a
     * quick filter other than All (#171). */
    hidden: boolean;
    /** A Payment Category (ADR 0010). Its name follows the account, and
     * its activity is derived rather than summed from transactions. */
    payment: boolean;
    /** A loan's paired category (ADR 0050): its target is the loan's
     * monthly debt payment (ADR 0052). */
    loanPayment: boolean;
    /** Cash overspending to cover this month: how far the cash left this
     * month is below 0. Credit overspending is not included. The plan's
     * total is `totals.overspending`. */
    overspending: number;
    /** Card spending this category didn't cover. It never lowers Ready to Assign. */
    creditOverspending: number;
  };

/** The pinned Uncategorized row for one Budget Month, or absent when
 * showUncategorizedRow says it stays hidden. Budgeted is always 0 and
 * isn't stored here. */
export interface UncategorizedRow {
  /** This month's on-budget uncategorized activity, milliunits. */
  activity: number;
  /** Rolled-over Available, milliunits (ADR 0009). */
  available: number;
  /** Transactions the viewed month's uncategorized list shows. */
  count: number;
  /** How far the cash left this month is below 0 (red). */
  cashOverspending: number;
  /** Uncategorized card spending nothing covered (amber, ADR 0010). It
   * never lowers Ready to Assign. */
  creditOverspending: number;
}

export type BudgetMonthRows = {
  groups: {
    id: string;
    name: string;
    /** Whether the group has *no* categories at all — including hidden
     * ones, which are filtered out of `categories` for display but still
     * count (see CategoryGroupSection's own `isEmpty` doc comment). */
    isEmpty: boolean;
    /** The Credit Card Payments group can't be renamed, added to, or deleted. */
    locked: boolean;
    categories: BudgetCategoryRow[];
  }[];
  categoryOptions: CategoryOption[];
  hiddenCategories: (BudgetCategoryRow & { groupId: string; groupName: string })[];
  /** Plan-level Underfunded, overspending and Cost to Be Me, over every
   * category, hidden ones included (ADR 0011). */
  totals: PlanTotals;
  /** The viewed month's Ready to Assign and its Breakdown (ADR 0009). */
  readyToAssign: ReadyToAssignBreakdown;
  /** Next-Month Warning when this month looks fine but next wouldn't (#226). */
  nextMonthWarning: NextMonthWarning | null;
  /** Every category's Auto-Assign inputs, in display order (#219). */
  autoAssignCategories: AutoAssignCategory[];
  /** The most an Auto-Assign run may add: Ready to Assign, or in an earlier
   * month the lowest figure from it through the current month (#163). */
  autoAssignLimit: number;
  /** Pinned at the top of the budget table. Null when the month has no
   * uncategorized transactions and Available is zero (#225). */
  uncategorized: UncategorizedRow | null;
  /** The drawer's Month Summary (#227): every category, hidden ones and
   * Payment Categories included, plus Uncategorized. */
  monthSummary: MonthSummary;
};

/** Works out a row's Target state from its stored target rows, whether this month is snoozed, and its
 * assignments by month (a yearly Set aside counts this cycle's). */
function targetStateFor(
  row: CategoryRow,
  rows: TargetRow[],
  snoozed: boolean,
  assignedByMonth: Map<string, number> | undefined,
  month: Date,
  overspend: { cash: number; credit: number },
  /** What the card owes, for a Payment Category in the current month or
   * later; null otherwise (ADR 0042). */
  cardOwes: number | null = null,
  /** The month is after the current one (ADR 0048). */
  future = false,
): CategoryTargetState {
  const effective = effectiveTarget(rows, month);
  const target = effective && pickTarget(effective);
  const card = cardOwes !== null ? { owed: cardOwes, available: row.available } : undefined;
  const funding = { carriedIn: row.carriedIn, assigned: row.budgeted, snoozed, assignedByMonth, card, future };
  const need = target
    ? needFor(target, funding, month)
    : cardOwes !== null
      ? cardBalanceNeed({ owed: cardOwes, available: row.available, assigned: row.budgeted })
      : null;
  return {
    target,
    history: historyFor(rows),
    need,
    snoozed,
    status: targetStatus(target, need, {
      ...funding,
      available: row.available,
      cashOverspending: overspend.cash,
      creditOverspending: overspend.credit,
    }),
  };
}

/** What a Payment Category's card owes, or null for an ordinary category
 * or a past month (ADR 0042). */
function cardOwesFor(cardId: string | null, balances: Map<string, number>, isPast: boolean): number | null {
  return cardId != null && !isPast ? cardOwed(balances.get(cardId) ?? 0) : null;
}

function displayedActivity(
  category: { paymentForAccountId: string | null; transactions: { amount: number }[] },
  derived: CategoryMonthFigures | undefined,
): number {
  if (category.paymentForAccountId != null) return derived?.activity ?? 0;
  return category.transactions.reduce((sum, transaction) => sum + transaction.amount, 0);
}

function overspendFor(derived: CategoryMonthFigures | undefined, available: number): { cash: number; credit: number } {
  return {
    cash: derived?.cashOverspend ?? Math.max(0, -available),
    credit: derived?.creditOverspend ?? 0,
  };
}

function cashOverspendTotals(derived: Map<string, Map<string, CategoryMonthFigures>>): MonthlyTotals {
  const totals: MonthlyTotals = new Map();
  for (const [categoryId, months] of derived) {
    for (const [key, figures] of months) {
      if (figures.cashOverspend !== 0) addToMonthlyTotals(totals, categoryId, key, figures.cashOverspend);
    }
  }
  return totals;
}

function addToMonthlyTotals(totals: MonthlyTotals, categoryId: string, monthKey: string, amount: number) {
  let months = totals.get(categoryId);
  if (!months) totals.set(categoryId, (months = new Map()));
  months.set(monthKey, (months.get(monthKey) ?? 0) + amount);
}

/**
 * Every month's assigned and activity totals before `nextMonth`, per
 * category. Activity is grouped by category, account and month in SQL
 * (#135): Prisma's groupBy can't group by a truncated date. Transaction
 * dates are UTC wall-clock
 * times in a timestamp without time zone, so date_trunc gives the UTC
 * Budget Month. The upper bound is bound as a timestamp literal too: a JS
 * Date parameter arrives as timestamptz, and comparing it to the column
 * would depend on the database session's time zone.
 */
async function loadMonthlyTotals(budgetId: string, categoryIds: string[], nextMonth: Date) {
  const assignedByMonth: MonthlyTotals = new Map();
  const activityRows: ActivityRow[] = [];
  const cardTransfers: Map<string, Map<string, number>> = new Map();
  if (categoryIds.length === 0) return { assignedByMonth, activityRows, cardTransfers };

  const bound = `${formatBudgetMonth(nextMonth)}-01`;
  const [assignments, activity, transfers] = await Promise.all([
    prisma.categoryMonth.findMany({
      where: { categoryId: { in: categoryIds }, month: { lt: nextMonth }, budgeted: { not: 0 } },
      select: { categoryId: true, month: true, budgeted: true },
    }),
    // Per category, account, and month (#135, ADR 0010). The account's type
    // says which of that activity is card spending.
    prisma.$queryRaw<{ categoryId: string; accountId: string; accountType: string; month: string; amount: bigint }[]>`
      SELECT t."categoryId" AS "categoryId",
             t."accountId" AS "accountId",
             a."type"::text AS "accountType",
             to_char(date_trunc('month', t."date"), 'YYYY-MM') AS "month",
             SUM(t."amount")::bigint AS "amount"
      FROM "Transaction" t
      JOIN "Account" a ON a.id = t."accountId"
      WHERE t."categoryId" IN (${Prisma.join(categoryIds)})
        AND a."onBudget" = true
        AND t."date" < ${bound}::timestamp
      GROUP BY 1, 2, 3, 4
    `,
    // The card side of an on-budget payment: a transfer into the card from a
    // cash account. A cash advance out of the card, or a transfer between two
    // cards, moves no money between categories (ADR 0044).
    prisma.$queryRaw<{ accountId: string; month: string; amount: bigint }[]>`
      SELECT t."accountId" AS "accountId",
             to_char(date_trunc('month', t."date"), 'YYYY-MM') AS "month",
             SUM(t."amount")::bigint AS "amount"
      FROM "Transaction" t
      JOIN "Account" a ON a.id = t."accountId"
      JOIN "Transaction" other ON other.id = t."transferTransactionId"
      JOIN "Account" otherAccount ON otherAccount.id = other."accountId"
      WHERE a."budgetId" = ${budgetId}
        AND a."onBudget" = true
        AND otherAccount."onBudget" = true
        AND a."type" IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
        AND otherAccount."type" NOT IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
        AND t."amount" > 0
        AND t."date" < ${bound}::timestamp
      GROUP BY 1, 2
    `,
  ]);

  for (const row of assignments) {
    addToMonthlyTotals(assignedByMonth, row.categoryId, formatBudgetMonth(row.month), row.budgeted);
  }
  for (const row of activity) {
    activityRows.push({
      categoryId: row.categoryId,
      accountId: row.accountId,
      accountType: row.accountType,
      month: row.month,
      amount: Number(row.amount),
    });
  }
  for (const row of transfers) {
    addToMonthlyTotals(cardTransfers, row.accountId, row.month, Number(row.amount));
  }
  return { assignedByMonth, activityRows, cardTransfers };
}

/**
 * Each on-budget card's and line of credit's balance at the end of the
 * viewed month (ADR 0042): every transaction dated before `nextMonth`,
 * split lines left out since only the parent moves the balance (ADR 0016).
 * Skipped for a past month, since YNAB shows a card's Underfunded only
 * from the current month on, and for a budget with no cards.
 */
async function loadCardBalances(
  budgetId: string,
  nextMonth: Date,
  isPast: boolean,
  cardCount: number,
): Promise<Map<string, number>> {
  if (isPast || cardCount === 0) return new Map();
  const rows = await prisma.$queryRaw<{ accountId: string; balance: bigint }[]>`
    SELECT t."accountId" AS "accountId", SUM(t."amount")::bigint AS "balance"
    FROM "Transaction" t
    JOIN "Account" a ON a.id = t."accountId"
    WHERE a."budgetId" = ${budgetId}
      AND a."onBudget" = true
      AND a."type" IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
      AND t."parentTransactionId" IS NULL
      AND t."date" < ${`${formatBudgetMonth(nextMonth)}-01`}::timestamp
    GROUP BY 1
  `;
  return new Map(rows.map((row) => [row.accountId, Number(row.balance)]));
}

/**
 * What Ready to Assign needs beyond the categories' own monthly totals
 * (ADR 0008, ADR 0009, ADR 0010), in two queries:
 *
 * - on-budget transactions by month: the
 *   Inflow: Ready to Assign ones are income, and the uncategorized ones are
 *   the Uncategorized row's activity, which can overspend like any
 *   category. Off-budget accounts never count. An on↔on Transfer with no
 *   category (ADR 0007) is neither income nor uncategorized. A negative
 *   card Starting Balance stays outside the budget (ADR 0010); a
 *   positive one left uncategorized counts as a cash Uncategorized
 *   inflow, never as a card refund out of its Payment Category.
 *   Uncategorized rows stop before `nextMonth`; income reads one month
 *   further, so the Next-Month Warning (#226) gets next month's income
 *   from the same query;
 * - the total assigned in any month from `nextMonth` on.
 *
 * Dates are bound as timestamp literals for the reason loadMonthlyTotals
 * gives.
 */
async function loadReadyToAssignTotals(
  budgetId: string,
  categoryIds: string[],
  nextMonth: Date,
) {
  const incomeUntil = startOfNextMonth(nextMonth);
  const [onBudget, later, debtInflowByMonth] = await Promise.all([
    prisma.$queryRaw<
      { kind: "income" | "uncategorized"; month: string; amount: bigint; accountType: string; accountId: string }[]
    >`
      SELECT CASE WHEN t."categoryId" IS NULL THEN 'uncategorized' ELSE 'income' END AS "kind",
             to_char(date_trunc('month', t."date"), 'YYYY-MM') AS "month",
             SUM(t."amount")::bigint AS "amount",
             CASE WHEN t."categoryId" IS NULL AND p."name" IS DISTINCT FROM 'Starting Balance'
                  THEN a."type"::text ELSE '' END AS "accountType",
             CASE WHEN t."categoryId" IS NULL AND p."name" IS DISTINCT FROM 'Starting Balance'
                  THEN t."accountId" ELSE '' END AS "accountId"
      FROM "Transaction" t
      JOIN "Account" a ON a.id = t."accountId"
      LEFT JOIN "Category" c ON c.id = t."categoryId"
      LEFT JOIN "Payee" p ON p.id = t."payeeId"
      WHERE a."budgetId" = ${budgetId}
        AND a."onBudget" = true
        AND NOT (
          t."categoryId" IS NULL
          AND a."type" IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
          AND p."name" = 'Starting Balance'
          AND t."amount" < 0
        )
        AND (
          (t."categoryId" IS NULL AND t."transferTransactionId" IS NULL)
          OR c."systemKind" = 'READY_TO_ASSIGN'
        )
        -- #244 / ADR 0016: a split parent has no category, but its lines
        -- carry the money; it isn't Uncategorized.
        AND NOT EXISTS (
          SELECT 1 FROM "Transaction" line WHERE line."parentTransactionId" = t.id
        )
        AND t."date" < ${`${formatBudgetMonth(incomeUntil)}-01`}::timestamp
      GROUP BY 1, 2, 4, 5
    `,
    categoryIds.length === 0
      ? null
      : prisma.categoryMonth.aggregate({
          where: { categoryId: { in: categoryIds }, month: { gte: nextMonth } },
          _sum: { budgeted: true },
        }),
    loadDebtInflows(budgetId, incomeUntil),
  ]);

  const incomeByMonth = new Map<string, number>();
  const uncategorizedRows: ActivityRow[] = [];
  // Only income reads past `nextMonth`; uncategorized activity stays before it.
  const nextKey = formatBudgetMonth(nextMonth);
  for (const row of onBudget) {
    if (row.kind === "income") {
      incomeByMonth.set(row.month, (incomeByMonth.get(row.month) ?? 0) + Number(row.amount));
    } else if (row.month < nextKey) {
      uncategorizedRows.push({
        categoryId: UNCATEGORIZED,
        month: row.month,
        amount: Number(row.amount),
        accountId: row.accountId || null,
        accountType: row.accountType || null,
      });
    }
  }
  return { incomeByMonth, debtInflowByMonth, uncategorizedRows, assignedAfter: later?._sum.budgeted ?? 0 };
}

interface CardRowRecord {
  id: string;
  parentId: string | null;
  accountId: string;
  month: string;
  amount: number;
  categoryId: string | null;
  categoryKind: string | null;
  payeeName: string | null;
  isTransfer: boolean;
  otherType: string | null;
  otherOnBudget: boolean | null;
}

/** An on-budget transfer's kind: a payment in or an advance out when the
 * other side is a cash account; a move between cards is "other". */
function transferKind(row: CardRowRecord): CardRowKind {
  if (isDebtAccountType(row.otherType ?? "")) return "other";
  return row.amount > 0 ? "payment" : "advance";
}

/** Income (or any other system category) and an uncategorized Starting
 * Balance only move the balance. */
function movesBalanceOnly(row: CardRowRecord, hasLines: boolean): boolean {
  if (row.categoryKind !== null) return true;
  return !hasLines && row.categoryId == null && row.payeeName === STARTING_BALANCE_PAYEE;
}

/** What a card row is for the in-credit rule (ADR 0045). */
function cardRowKind(row: CardRowRecord, hasLines: boolean): CardRowKind {
  if (row.isTransfer && row.otherOnBudget) return transferKind(row);
  return movesBalanceOnly(row, hasLines) ? "other" : "spending";
}

/**
 * Every on-budget card's rows before `until`, in date order, as the
 * in-credit rule reads them (ADR 0045): a split's lines become its
 * spending lines, and a line with no category is Uncategorized. Lines in
 * a system category (Inflow: Ready to Assign) aren't spending and are left
 * out.
 */
async function loadCardRows(budgetId: string, until: Date): Promise<CardRow[]> {
  const records = await prisma.$queryRaw<(Omit<CardRowRecord, "amount"> & { amount: number | bigint })[]>`
    SELECT t.id AS "id",
           t."parentTransactionId" AS "parentId",
           t."accountId" AS "accountId",
           to_char(date_trunc('month', t."date"), 'YYYY-MM') AS "month",
           t."amount" AS "amount",
           t."categoryId" AS "categoryId",
           c."systemKind"::text AS "categoryKind",
           p."name" AS "payeeName",
           (t."transferTransactionId" IS NOT NULL) AS "isTransfer",
           twinAccount."type"::text AS "otherType",
           twinAccount."onBudget" AS "otherOnBudget"
    FROM "Transaction" t
    JOIN "Account" a ON a.id = t."accountId"
    LEFT JOIN "Category" c ON c.id = t."categoryId"
    LEFT JOIN "Payee" p ON p.id = t."payeeId"
    LEFT JOIN "Transaction" twin ON twin.id = t."transferTransactionId"
    LEFT JOIN "Account" twinAccount ON twinAccount.id = twin."accountId"
    WHERE a."budgetId" = ${budgetId}
      AND a."onBudget" = true
      AND a."type" IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
      AND t."date" < ${`${formatBudgetMonth(until)}-01`}::timestamp
    ORDER BY t."accountId", t."date", t."createdAt", t.id
  `;
  const lines = new Map<string, { categoryId: string; amount: number }[]>();
  for (const record of records) {
    if (!record.parentId || record.categoryKind !== null) continue;
    const list = lines.get(record.parentId) ?? [];
    list.push({ categoryId: record.categoryId ?? UNCATEGORIZED, amount: Number(record.amount) });
    lines.set(record.parentId, list);
  }
  return records
    .filter((record) => !record.parentId)
    .map((record) => {
      const row = { ...record, amount: Number(record.amount) };
      const split = lines.get(record.id);
      return {
        accountId: row.accountId,
        month: row.month,
        amount: row.amount,
        kind: cardRowKind(row, split !== undefined),
        lines: split ?? [{ categoryId: row.categoryId ?? UNCATEGORIZED, amount: row.amount }],
      };
    });
}

/**
 * The in-credit rule's effects on the budget math (ADR 0045): activity
 * rows that move each cash part from card spending to cash spending (the
 * category's total is unchanged), kept to months before `bound`, and the
 * change to Ready to Assign's debt inflow. Nothing for a budget with no
 * cards.
 */
async function loadInCreditEffects(budgetId: string, bound: Date, cardCount: number) {
  if (cardCount === 0) return { activityRows: [] as ActivityRow[], debtInflow: new Map<string, number>() };
  const effects = inCreditEffects(await loadCardRows(budgetId, startOfNextMonth(bound)));
  const boundKey = formatBudgetMonth(bound);
  const activityRows: ActivityRow[] = effects.cash
    .filter((part) => part.month < boundKey)
    .flatMap((part) => [
      { categoryId: part.categoryId, month: part.month, amount: part.amount, accountId: null, accountType: null },
      {
        categoryId: part.categoryId,
        month: part.month,
        amount: -part.amount,
        accountId: part.accountId,
        accountType: "CREDIT_CARD",
      },
    ]);
  return { activityRows, debtInflow: effects.debtInflow };
}

/** Two month-keyed totals added together. */
function sumByMonth(a: Map<string, number>, b: Map<string, number>): Map<string, number> {
  const sum = new Map(a);
  for (const [key, amount] of b) sum.set(key, (sum.get(key) ?? 0) + amount);
  return sum;
}

/**
 * YNAB's "Inflow from Debt Account" by month (ADR 0044): the cash side of
 * every on-budget transfer from a card or line of credit into a cash
 * account, such as a cash advance. It reads through the same month as
 * income, for the Next-Month Warning.
 */
async function loadDebtInflows(budgetId: string, until: Date): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ month: string; debtInflow: bigint }[]>`
    SELECT to_char(date_trunc('month', t."date"), 'YYYY-MM') AS "month",
           SUM(t."amount")::bigint AS "debtInflow"
    FROM "Transaction" t
    JOIN "Account" a ON a.id = t."accountId"
    JOIN "Transaction" source ON source.id = t."transferTransactionId"
    JOIN "Account" sourceAccount ON sourceAccount.id = source."accountId"
    WHERE a."budgetId" = ${budgetId}
      AND a."onBudget" = true
      AND a."type" NOT IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
      AND sourceAccount."onBudget" = true
      AND sourceAccount."type" IN ('CREDIT_CARD', 'LINE_OF_CREDIT')
      AND t."amount" > 0
      AND t."date" < ${`${formatBudgetMonth(until)}-01`}::timestamp
    GROUP BY 1
  `;
  return new Map(rows.map((row) => [row.month, Number(row.debtInflow)]));
}

/**
 * How many transactions the viewed month's uncategorized list shows.
 * Same where as accounts/all (every account, starting-balance rows left
 * out), plus the `__uncategorized__` filter and the month's dates, so
 * "N need a category" matches that list (#225). Activity and Available
 * stay the on-budget totals from loadReadyToAssignTotals; an off-budget
 * row can change the count without changing those figures.
 */
async function countUncategorizedInMonth(budgetId: string, month: Date): Promise<number> {
  const { from, to } = monthDateRange(month);
  const filters = {
    dateFrom: from,
    dateTo: to,
    preset: null,
    category: UNCATEGORIZED,
    direction: "all" as const,
    q: "",
  };
  return prisma.transaction.count({
    where: {
      ...allAccountsTransactionWhere(budgetId),
      ...transactionFiltersWhere(filters),
      // #244: the same split scope as the list, so a split parent is never
      // counted and an uncategorized line is (ADR 0016).
      ...splitScopeWhere(filters),
    },
  });
}

/**
 * The budget page's full month view for one budget: every category group
 * (with its non-hidden categories rendered as rows), the slimmed-down
 * per-group category list the "move money to…" popover uses, and every
 * hidden category collected into its own synthetic section. Gathers the
 * per-month totals balanceFor/rowFor need (#98, ADR 0009) —
 * `month` must be a Budget Month, the UTC 1st (src/lib/budgetMonth.ts).
 */
export async function getBudgetMonthRows(
  budgetId: string,
  month: Date,
  current: Date = currentBudgetMonth(),
): Promise<BudgetMonthRows> {
  const nextMonth = startOfNextMonth(month);

  // The system Inflow group isn't a section of the budget page (ADR
  // 0008): Inflow: Ready to Assign can't be assigned to, and its money is
  // the Ready to Assign figure instead of a row. Credit Card Payments is
  // (ADR 0010), pinned last, just above the synthetic Hidden section.
  const [loadedGroups, budget] = await Promise.all([
    prisma.categoryGroup.findMany({
    where: {
      budgetId,
      OR: [{ systemKind: null }, { systemKind: "CREDIT_CARD_PAYMENTS" }],
    },
    orderBy: { sortOrder: "asc" },
    include: {
      categories: {
        orderBy: { sortOrder: "asc" },
        include: {
          months: { where: { month } },
          // Off-budget accounts never count toward the budget (ADR
          // 0008), here or in loadMonthlyTotals' earlier months.
          transactions: {
            where: { date: { gte: month, lt: nextMonth }, account: { onBudget: true } },
            select: { amount: true },
          },
          // Every row, newest first: effectiveTarget picks the one in effect
          // (ADR 0011) and the editor shows the rest as the target's history.
          targets: { orderBy: { startMonth: "desc" } },
          targetSnoozes: { where: { month }, select: { id: true } },
        },
      },
    },
  }),
    prisma.budget.findUniqueOrThrow({
      where: { id: budgetId },
      select: {
        currency: true,
        // Only the row in effect this month matters (ADR 0016).
        expectedIncomes: {
          where: { startMonth: { lte: month } },
          orderBy: { startMonth: "desc" },
          take: 1,
          select: { startMonth: true, amount: true },
        },
      },
    }),
  ]);
  const groups = [
    ...loadedGroups.filter((group) => group.systemKind !== "CREDIT_CARD_PAYMENTS"),
    ...loadedGroups.filter((group) => group.systemKind === "CREDIT_CARD_PAYMENTS"),
  ];

  const categoryIds = groups.flatMap((g) => g.categories.map((c) => c.id));
  const paymentCategoryByCard = new Map(
    groups.flatMap((group) =>
      group.categories.flatMap((category) =>
        category.paymentForAccountId ? [[category.paymentForAccountId, category.id] as const] : [],
      ),
    ),
  );
  const paymentCategoryIds = new Set(paymentCategoryByCard.values());

  // Available rolls over month by month (ADR 0009, see balanceFor), so it
  // needs every earlier month's assigned and activity per category. An
  // earlier month also loads through the current one: Auto-Assign there may
  // only add what keeps every month up to now at $0 or more (#163). The
  // extra months don't change this month's figures, which only read up to
  // the month itself.
  const isPast = month.getTime() < current.getTime();
  const isFuture = month.getTime() > current.getTime();
  const totalsBound = isPast ? startOfNextMonth(current) : nextMonth;
  const [{ assignedByMonth, activityRows, cardTransfers }, readyToAssignTotals, uncategorizedCount, inCredit, cardBalances] =
    await Promise.all([
      loadMonthlyTotals(budgetId, categoryIds, totalsBound),
      loadReadyToAssignTotals(budgetId, categoryIds, totalsBound),
      countUncategorizedInMonth(budgetId, month),
      loadInCreditEffects(budgetId, totalsBound, paymentCategoryByCard.size),
      loadCardBalances(budgetId, nextMonth, isPast, paymentCategoryByCard.size),
    ]);
  const debtInflowByMonth = sumByMonth(readyToAssignTotals.debtInflowByMonth, inCredit.debtInflow);
  const folded = foldActivityRows(
    [...activityRows, ...readyToAssignTotals.uncategorizedRows, ...inCredit.activityRows],
    paymentCategoryIds,
  );
  const activityByMonth = folded.totals;
  const derived = deriveCreditCardMonths({
    spendingCategoryIds: [...categoryIds.filter((id) => !paymentCategoryIds.has(id)), UNCATEGORIZED],
    paymentCategoryByCard,
    assignedByCategory: assignedByMonth,
    cash: folded.cash,
    cards: folded.cards,
    cardTransfers,
    through: formatBudgetMonth(addMonths(totalsBound, -1)),
    minorUnit: minorUnitMilliunits(budget.currency),
  });
  for (const categoryId of paymentCategoryIds) {
    for (const [key, figures] of derived.get(categoryId) ?? []) {
      if (figures.activity !== 0) addToMonthlyTotals(activityByMonth, categoryId, key, figures.activity);
    }
  }
  const cashOverspentByMonth = cashOverspendTotals(derived);
  const monthKey = formatBudgetMonth(month);

  function categoryRow(category: (typeof groups)[number]["categories"][number]): BudgetCategoryRow {
    const derivedMonth = derived.get(category.id)?.get(monthKey);
    const row = rowFor(
      {
        id: category.id,
        name: category.name,
        budgeted: category.months[0]?.budgeted ?? 0,
        activity: displayedActivity(category, derivedMonth),
      },
      assignedByMonth,
      activityByMonth,
      month,
    );
    const overspend = overspendFor(derivedMonth, row.available);
    return {
      ...row,
      hidden: category.hidden,
      payment: category.paymentForAccountId != null,
      loanPayment: category.loanForAccountId != null,
      ...targetStateFor(
        row,
        category.targets,
        category.targetSnoozes.length > 0,
        assignedByMonth.get(category.id),
        month,
        overspend,
        cardOwesFor(category.paymentForAccountId, cardBalances, isPast),
        isFuture,
      ),
      overspending: overspend.cash,
      creditOverspending: overspend.credit,
    };
  }

  // Slimmed-down category list (just id/name/available) for the "move
  // money to…" popover on each Available cell. Includes hidden categories
  // too — they still have money in them, and still need somewhere to move
  // it to/from. Uncategorized is not a Move Money option (#134, #225).
  const categoryOptions = groups.map((group) => ({
    id: group.id,
    name: group.name,
    categories: group.categories.map((c) => ({
      id: c.id,
      name: c.name,
      available: balanceFor(c.id, assignedByMonth, activityByMonth, month).available,
    })),
  }));

  // Hiding is presentational only — a hidden category keeps its real
  // categoryGroupId/sortOrder (see the `hidden` field's doc comment in
  // schema.prisma) — so it's filtered out of its real group's rendered
  // rows here and collected into one synthetic "Hidden" section instead,
  // appended after every real group. That section only renders at all
  // when it's non-empty.
  const hiddenCategories = groups.flatMap((group) =>
    group.categories
      .filter((c) => c.hidden)
      .map((category) => ({ ...categoryRow(category), groupId: group.id, groupName: group.name })),
  );

  const visibleGroups = groups.map((group) => ({
    id: group.id,
    name: group.name,
    isEmpty: group.categories.length === 0,
    locked: group.systemKind === "CREDIT_CARD_PAYMENTS",
    categories: group.categories.filter((c) => !c.hidden).map(categoryRow),
  }));
  const visibleRows = visibleGroups.flatMap((group) => group.categories);

  // Auto-Assign's inputs (#219): every ordinary category, hidden ones in
  // their real group, in display order. Uncategorized is never a target
  // (#147, #225).
  const rowsById = new Map([...visibleRows, ...hiddenCategories].map((row) => [row.id, row]));
  const autoAssignCategories: AutoAssignCategory[] = groups.flatMap((group, groupIndex) =>
    group.categories.map((category, categoryIndex) => {
      const row = rowsById.get(category.id)!;
      return {
        id: row.id,
        name: row.name,
        groupId: group.id,
        hidden: row.hidden,
        order: groupIndex * 10_000 + categoryIndex,
        assigned: row.budgeted,
        available: row.available,
        needed: row.need?.needed ?? 0,
        due: nextDue(row.target, month),
        overfunded: overfundedBy(row.target, row.need, { carriedIn: row.carriedIn, assigned: row.budgeted, future: isFuture }, month),
        history: autoAssignHistory(assignedByMonth.get(row.id), activityByMonth.get(row.id), month),
        payment: row.payment,
      };
    }),
  );

  // The Uncategorized row's Available uses the same activity map Ready to
  // Assign does (on-budget, categoryId null, cash and card rows folded
  // together), under the sentinel key, with nothing assigned.
  // `UNCATEGORIZED` is not a category id.
  const uncategorizedActivity = activityByMonth.get(UNCATEGORIZED) ?? new Map<string, number>();
  const { carriedIn: uncategorizedCarriedIn, available: uncategorizedAvailable } = balanceFor(
    UNCATEGORIZED,
    new Map(),
    new Map([[UNCATEGORIZED, uncategorizedActivity]]),
    month,
  );
  const uncategorizedOverspend = overspendFor(derived.get(UNCATEGORIZED)?.get(monthKey), uncategorizedAvailable);
  const uncategorized: UncategorizedRow | null = showUncategorizedRow(uncategorizedCount, uncategorizedAvailable)
    ? {
        activity: uncategorizedActivity.get(monthKey) ?? 0,
        available: uncategorizedAvailable,
        count: uncategorizedCount,
        cashOverspending: uncategorizedOverspend.cash,
        creditOverspending: uncategorizedOverspend.credit,
      }
    : null;

  // Every ordinary category counts, hidden ones included (ADR 0009).
  const readyToAssignIn = (m: Date) =>
    readyToAssignFor({
      month: m,
      current,
      incomeByMonth: readyToAssignTotals.incomeByMonth,
      debtInflowByMonth,
      assignedByMonth,
      assignedAfter: readyToAssignTotals.assignedAfter,
      activityByMonth,
      cashOverspentByMonth,
    });
  const readyToAssign = readyToAssignIn(month);
  // Adding money in an earlier month lowers it and every month after it, so
  // Auto-Assign there may add only the lowest of those figures (#163).
  let autoAssignLimit = readyToAssign.total;
  for (let m = addMonths(month, 1); isPast && m.getTime() <= current.getTime(); m = addMonths(m, 1)) {
    autoAssignLimit = Math.min(autoAssignLimit, readyToAssignIn(m).total);
  }

  const warning = nextMonthWarningFor({
    rows: [...visibleRows, ...hiddenCategories],
    uncategorizedCashOverspending: uncategorizedOverspend.cash,
    readyToAssign: readyToAssign.total,
    incomeByMonth: readyToAssignTotals.incomeByMonth,
    debtInflowByMonth,
    nextMonth,
    isPast,
  });

  // Counts Uncategorized even when its row is hidden: a hidden row's
  // figures are all 0 anyway.
  const allRows = [...visibleRows, ...hiddenCategories];
  const monthSummary = monthSummaryFor({
    rows: allRows,
    uncategorized: {
      carriedIn: uncategorizedCarriedIn,
      activity: uncategorizedActivity.get(monthKey) ?? 0,
      available: uncategorizedAvailable,
      cashOverspending: uncategorizedOverspend.cash,
      creditOverspending: uncategorizedOverspend.credit,
    },
    nextMonthCostToBeMe: nextMonthCostToBeMe(
      groups.flatMap((group) =>
        group.categories.map((category) => ({
          targets: category.targets,
          available: rowsById.get(category.id)!.available,
          assignedByMonth: assignedByMonth.get(category.id),
        })),
      ),
      nextMonth,
      nextMonth.getTime() > current.getTime(),
    ),
    expectedIncome: effectiveExpectedIncome(budget.expectedIncomes, month),
  });

  return {
    groups: visibleGroups,
    categoryOptions,
    hiddenCategories,
    // Uncategorized has no Target and its Budgeted is 0, so this only adds
    // its cash overspending to the plan-wide total (#225), never its
    // Credit Overspending (ADR 0010). A hidden row's Available is 0, which
    // adds nothing.
    totals: planTotals([
      ...visibleRows,
      ...hiddenCategories,
      ...(uncategorized
        ? [{ target: null, need: null, available: uncategorized.available, overspending: uncategorized.cashOverspending }]
        : []),
    ]),
    autoAssignCategories,
    autoAssignLimit,
    readyToAssign,
    uncategorized,
    nextMonthWarning: warning,
    monthSummary,
  };
}

/**
 * The Next-Month Warning for the viewed month (#226). Cash overspending
 * counts every row, hidden ones and Payment Categories included, plus
 * Uncategorized (ADR 0009). Each row's `overspending` is already cash
 * only, so Credit Overspending never counts (ADR 0010).
 */
function nextMonthWarningFor({
  rows,
  uncategorizedCashOverspending,
  readyToAssign,
  incomeByMonth,
  debtInflowByMonth,
  nextMonth,
  isPast,
}: {
  rows: { id: string; name: string; overspending: number }[];
  uncategorizedCashOverspending: number;
  readyToAssign: number;
  incomeByMonth: Map<string, number>;
  /** Next month's cash advances add to its Ready to Assign too (ADR 0044). */
  debtInflowByMonth: Map<string, number>;
  nextMonth: Date;
  isPast: boolean;
}): NextMonthWarning | null {
  const nextKey = formatBudgetMonth(nextMonth);
  const nextMonthIncome = (incomeByMonth.get(nextKey) ?? 0) + (debtInflowByMonth.get(nextKey) ?? 0);
  const categories: NextMonthWarningCategory[] = rows
    .filter((row) => row.overspending > 0)
    .map((row) => ({ id: row.id, name: row.name, overspending: row.overspending }));
  if (uncategorizedCashOverspending > 0) {
    categories.push({ id: null, name: "Uncategorized", overspending: uncategorizedCashOverspending });
  }
  const cashOverspending = categories.reduce((sum, category) => sum + category.overspending, 0);
  return nextMonthWarning({ readyToAssign, cashOverspending, nextMonthIncome, isPast, categories });
}

/**
 * A category's Auto-Assign history (#147): the 12 months before `month`,
 * oldest first, with where its Assigned and its Assigned-or-Activity start.
 */
function autoAssignHistory(
  assigned: Map<string, number> | undefined,
  activity: Map<string, number> | undefined,
  month: Date,
): AutoAssignHistory {
  const keys = Array.from({ length: 12 }, (_, i) => formatBudgetMonth(addMonths(month, i - 12)));
  const target = formatBudgetMonth(month);
  const firstIndex = (months: (Map<string, number> | undefined)[]) => {
    const earliest = months
      .flatMap((m) => [...(m ?? [])].filter(([key, amount]) => key < target && amount !== 0).map(([key]) => key))
      .sort()[0];
    if (earliest === undefined) return null;
    // Before the window counts from its start; inside it, from that month.
    return earliest < keys[0] ? 0 : keys.indexOf(earliest);
  };
  return {
    assigned: keys.map((key) => assigned?.get(key) ?? 0),
    spent: keys.map((key) => Math.max(0, -(activity?.get(key) ?? 0))),
    firstAssigned: firstIndex([assigned]),
    firstActive: firstIndex([assigned, activity]),
  };
}

/**
 * The months a budget can be navigated to (#124), from its creation date
 * and three aggregates: the earliest transaction, the earliest assignment
 * row and the latest month with money assigned.
 */
export async function getBudgetMonthRange(
  budgetId: string,
  now: Date = new Date(),
): Promise<BudgetMonthRange> {
  const inBudget = { category: { categoryGroup: { budgetId } } };
  const [budget, transactions, firstAssignment, lastAssignment] = await Promise.all([
    prisma.budget.findUniqueOrThrow({ where: { id: budgetId }, select: { createdAt: true } }),
    prisma.transaction.aggregate({ where: { account: { budgetId } }, _min: { date: true } }),
    prisma.categoryMonth.aggregate({ where: inBudget, _min: { month: true } }),
    prisma.categoryMonth.aggregate({
      where: { ...inBudget, budgeted: { not: 0 } },
      _max: { month: true },
    }),
  ]);
  return navigableRange(
    {
      budgetCreatedAt: budget.createdAt,
      earliestTransaction: transactions._min.date,
      earliestAssignment: firstAssignment._min.month,
      latestAssignment: lastAssignment._max.month,
    },
    currentBudgetMonth(now),
  );
}

/**
 * Validates the `YYYY-MM` month a budget-page form sends (#124) into its
 * UTC first-of-month, rejecting a malformed month or one outside the
 * budget's navigable range.
 */
export async function requireNavigableMonth(budgetId: string, input: string): Promise<Date> {
  const month = parseBudgetMonth(input);
  if (!month) {
    throw new Error("month must be YYYY-MM");
  }
  if (!isInRange(month, await getBudgetMonthRange(budgetId))) {
    throw new UserError("monthOutOfRange");
  }
  return month;
}

/**
 * What the Delete Category dialog (ADR 0012) shows for each category in
 * the budget: its transaction count, which decides whether a replacement
 * is required, and what returns to Ready to Assign otherwise. Covers every
 * month, future ones included, since a delete removes them all. Only a
 * hint for the dialog: deleteCategory counts the transactions again.
 */
export async function getCategoryDeleteInfo(budgetId: string): Promise<Record<string, CategoryDeleteInfo>> {
  // Only regular categories can be deleted: not Inflow: Ready to Assign,
  // not a Payment Category, so neither system group is read.
  const inBudget = { categoryGroup: { budgetId, systemKind: null }, paymentForAccountId: null };
  const [categories, counts, assignments] = await Promise.all([
    prisma.category.findMany({ where: inBudget, select: { id: true } }),
    prisma.transaction.groupBy({
      by: ["categoryId"],
      where: { category: inBudget },
      _count: { _all: true },
    }),
    prisma.categoryMonth.findMany({
      where: { category: inBudget, budgeted: { not: 0 } },
      select: { categoryId: true, budgeted: true },
    }),
  ]);
  const countById = new Map(counts.map((row) => [row.categoryId, row._count._all]));
  const assignedById = new Map<string, { budgeted: number }[]>();
  for (const row of assignments) {
    assignedById.set(row.categoryId, [...(assignedById.get(row.categoryId) ?? []), row]);
  }
  const info: Record<string, CategoryDeleteInfo> = {};
  for (const { id } of categories) {
    info[id] = {
      transactionCount: countById.get(id) ?? 0,
      ...deleteSummary(assignedById.get(id) ?? []),
    };
  }
  return info;
}
