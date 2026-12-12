import { loadSpendingReport } from "@/lib/reflect";
import { reflectQuery } from "@/lib/reflectFilters";
import { ReflectFilterBar } from "@/components/ReflectFilterBar";
import { ReflectTabs } from "@/components/ReflectTabs";
import { SpendingReportView } from "@/components/SpendingReportView";
import { loadReflectPage } from "../reflectPage";

export const dynamic = "force-dynamic";

const PATH = "/reflect/spending";

/**
 * Spending Breakdown and Trends (#246): read-only, derived from
 * transactions at read time. Filters live in the URL (src/lib/reflectFilters.ts).
 */
export default async function SpendingPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { budget, filters, options, report } = await loadReflectPage(
    searchParams,
    loadSpendingReport,
  );

  return (
    <div className="space-y-300">
      <h1 className="text-h2 text-neutral-800 sm:text-h1">Reflect</h1>
      <ReflectTabs active={PATH} query={reflectQuery(filters)} />
      <ReflectFilterBar path={PATH} filters={filters} options={options} />
      <SpendingReportView report={report} currency={budget.currency} />
    </div>
  );
}
