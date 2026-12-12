import { loadIncomeExpenseReport } from "@/lib/reflect";
import { reflectQuery } from "@/lib/reflectFilters";
import { ReflectFilterBar } from "@/components/ReflectFilterBar";
import { ReflectTabs } from "@/components/ReflectTabs";
import { IncomeExpenseReportView } from "@/components/IncomeExpenseReportView";
import { loadReflectPage } from "../reflectPage";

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
  const { budget, filters, options, report } = await loadReflectPage(
    searchParams,
    loadIncomeExpenseReport,
  );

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
