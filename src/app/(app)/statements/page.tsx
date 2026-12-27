import { getLocale, getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { getCurrentBudget } from "@/lib/budget";
import { isColumnDetectionEnabled } from "@/lib/importColumnDetection";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { effectiveTarget } from "@/lib/targets";
import { StatementTool } from "@/components/statements/StatementTool";
import { parseSavedAnalysis } from "@/lib/statementAnalysis";
import {
  applyStatementPlan,
  clearStatementAnalysis,
  detectStatementColumns,
  openStatementCards,
  saveStatementAnalysis,
  sortStatementPayees,
} from "./actions";

export const dynamic = "force-dynamic";

/**
 * Suggest from statements (#342, #343, #344, plan #336): reads 6 months of
 * a bank account's statement in the browser, finds the credit cards it paid
 * and offers to open them, sorts the spending (with each card's own
 * statement where the user adds it) into groups, asks for goals, and
 * suggests categories and targets to add after review. Reached from the
 * sidebar's budget menu. No file and no transaction is saved; the analysis
 * derived from them is kept in the Budget to pick up later (ADR 0032).
 */
export default async function StatementsPage() {
  const [budget, t, locale] = await Promise.all([getCurrentBudget(), getTranslations(), getLocale()]);
  const month = currentBudgetMonth();
  const [accounts, categories, saved] = await Promise.all([
    prisma.account.findMany({ where: { budgetId: budget.id }, select: { name: true } }),
    // The ordinary categories, for the review step to match names against
    // and to tell which already have a target this month.
    prisma.category.findMany({
      where: { categoryGroup: { budgetId: budget.id, systemKind: null }, systemKind: null, paymentForAccountId: null },
      select: { name: true, targets: { where: { startMonth: { lte: month } }, orderBy: { startMonth: "desc" }, take: 1 } },
    }),
    // The analysis saved last time (ADR 0032), to pick up where it was left.
    prisma.statementAnalysis.findUnique({ where: { budgetId: budget.id }, select: { data: true, updatedAt: true } }),
  ]);

  return (
    <div className="space-y-300">
      <div>
        <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("statements.title")}</h1>
        <p className="text-body text-neutral-600">{t("statements.subtitle")}</p>
      </div>
      <StatementTool
        budgetId={budget.id}
        currency={budget.currency}
        locale={locale}
        accountNames={accounts.map((a) => a.name)}
        columnDetection={isColumnDetectionEnabled(process.env)}
        detectStatementColumns={detectStatementColumns}
        openStatementCards={openStatementCards}
        sortStatementPayees={sortStatementPayees}
        existingCategories={categories.map((c) => ({ name: c.name, hasTarget: effectiveTarget(c.targets, month) !== null }))}
        applyStatementPlan={applyStatementPlan}
        savedAnalysis={saved ? parseSavedAnalysis(saved.data) : null}
        savedAt={saved ? saved.updatedAt.toISOString() : null}
        saveStatementAnalysis={saveStatementAnalysis}
        clearStatementAnalysis={clearStatementAnalysis}
      />
    </div>
  );
}
