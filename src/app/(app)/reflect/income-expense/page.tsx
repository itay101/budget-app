import { getCurrentBudget } from "@/lib/budget";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { getReflectOptions, loadIncomeExpenseReport } from "@/lib/reflect";
import { parseReflectFilters, reflectQuery } from "@/lib/reflectFilters";
import { ReflectFilterBar } from "@/components/ReflectFilterBar";
import { ReflectTabs } from "@/components/ReflectTabs";
import { IncomeExpenseReportView } from "@/components/IncomeExpenseReportView";
import { enterDueScheduledTransactions } from "../../accounts/scheduledEntry";

export const dynamic = "force-dynamic";

const PATH = "/reflect/income-expense";

/**
 * Income vs Expense (#246): read-only, derived from transactions at read
 * time. Filters live in the URL (src/lib/reflectFilters.ts).
 */
export default async function IncomeExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const budget = await getCurrentBudget();
  // ADR 0015: enter due Scheduled Transactions before reading any figure.
  await enterDueScheduledTransactions(budget.id);

  const filters = parseReflectFilters(params, currentBudgetMonth());
  const [options, report] = await Promise.all([
    getReflectOptions(budget.id),
    loadIncomeExpenseReport(budget.id, filters),
  ]);

  return (
    <div className="space-y-300">
      <h1 className="text-h2 text-neutral-800 sm:text-h1">Reflect</h1>
      <ReflectTabs active={PATH} query={reflectQuery(filters)} />
      <ReflectFilterBar path={PATH} filters={filters} options={options} />
      <IncomeExpenseReportView
        report={report}
        currency={budget.currency}
        categoriesPicked={filters.categoryIds.length > 0}
      />
    </div>
  );
}
