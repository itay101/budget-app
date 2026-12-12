import { getCurrentBudget } from "@/lib/budget";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { getReflectOptions } from "@/lib/reflect";
import { parseReflectFilters, type ReflectFilters } from "@/lib/reflectFilters";
import { enterDueScheduledTransactions } from "../accounts/scheduledEntry";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/**
 * What every Reflect report page reads: the current budget, its filters
 * from the URL, the options for the filter bar and the page's own report,
 * the last two side by side.
 */
export async function loadReflectPage<Report>(
  searchParams: SearchParams,
  loadReport: (budgetId: string, filters: ReflectFilters) => Promise<Report>,
  { includeOffBudget = false }: { includeOffBudget?: boolean } = {},
) {
  const params = await searchParams;
  const budget = await getCurrentBudget();
  // ADR 0015: enter due Scheduled Transactions before reading any figure.
  await enterDueScheduledTransactions(budget.id);

  const filters = parseReflectFilters(params, currentBudgetMonth());
  const [options, report] = await Promise.all([
    getReflectOptions(budget.id, { includeOffBudget }),
    loadReport(budget.id, filters),
  ]);
  return { budget, filters, options, report };
}
