import { prisma } from "@/lib/prisma";
import type { FlagNames } from "@/lib/flags";

/**
 * For each payee in the budget, the categoryId of that payee's most recent
 * transaction that has a category set (#88) — keyed by payee name, since
 * that's how TransactionsTable's payee field is edited (a plain text input
 * against a `payeeNames` datalist, not a payeeId select). Payees with no
 * categorized transaction yet are simply absent from the map.
 *
 * "Most recent" is by transaction date, ties broken by createdAt — the
 * `DISTINCT ON` groups by name rather than payeeId so it lines up with that
 * same by-name lookup on the client; `findOrCreatePayee` already treats a
 * budget's payee names as unique in practice (see its own comment), so
 * grouping by name here doesn't lose anything grouping by payeeId would
 * have kept. Payment Categories are never offered as a default (ADR 0010).
 */
async function getPayeeLastCategories(
  budgetId: string,
): Promise<Record<string, string>> {
  const rows = await prisma.$queryRaw<{ name: string; categoryId: string }[]>`
    SELECT DISTINCT ON (p.name) p.name AS name, t."categoryId" AS "categoryId"
    FROM "Transaction" t
    JOIN "Payee" p ON p.id = t."payeeId"
    JOIN "Account" a ON a.id = t."accountId"
    JOIN "Category" c ON c.id = t."categoryId"
    WHERE a."budgetId" = ${budgetId} AND t."categoryId" IS NOT NULL
      AND c."paymentForAccountId" IS NULL
    ORDER BY p.name, t.date DESC, t."createdAt" DESC
  `;

  return Object.fromEntries(rows.map((r) => [r.name, r.categoryId]));
}

/**
 * The category-group and payee-name lists used to populate the "editable
 * cell" controls (category <select>, payee <datalist>) on any transaction
 * table — shared by the single-account page and the all-accounts page so
 * they stay in sync. Also includes payeeLastCategory (#88), the same
 * per-payee default-category lookup, so the table can auto-fill a row's
 * category as soon as its payee is set. Payment Categories are omitted
 * from the picker (ADR 0010): no transaction can be categorized to one.
 * `flagNames` is the Budget's optional name per flag color (#245).
 */
export async function getTransactionEditOptions(budgetId: string) {
  const [categoryGroups, payees, payeeLastCategory, transferAccounts, flagNameRows] =
    await Promise.all([
      prisma.categoryGroup.findMany({
        where: { budgetId },
        orderBy: { sortOrder: "asc" },
        include: {
          categories: {
            orderBy: { sortOrder: "asc" },
            select: { id: true, name: true, paymentForAccountId: true },
          },
        },
      }),
      // ADR 0020: Hidden Payees stay out of the suggestions.
      prisma.payee.findMany({
        where: { budgetId, hidden: false },
        orderBy: { name: "asc" },
        select: { name: true },
      }),
      getPayeeLastCategories(budgetId),
      // #138: Transfers section of the payee picker — other open accounts.
      prisma.account.findMany({
        where: { budgetId, closed: false },
        orderBy: { name: "asc" },
        select: { id: true, name: true, onBudget: true },
      }),
      prisma.budgetFlagName.findMany({
        where: { budgetId },
        select: { color: true, name: true },
      }),
    ]);
  const flagNames: FlagNames = Object.fromEntries(
    flagNameRows.map((row) => [row.color, row.name]),
  );

  return {
    categoryGroups: categoryGroups
      .filter((group) => group.systemKind !== "CREDIT_CARD_PAYMENTS")
      .map((group) => ({
        id: group.id,
        name: group.name,
        categories: group.categories
          .filter((category) => category.paymentForAccountId == null)
          .map(({ id, name }) => ({ id, name })),
      })),
    payeeNames: payees.map((p) => p.name),
    payeeLastCategory,
    transferAccounts,
    flagNames,
  };
}
