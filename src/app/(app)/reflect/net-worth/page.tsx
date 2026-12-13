import { loadNetWorthReport } from "@/lib/reflect";
import { reflectQuery } from "@/lib/reflectFilters";
import { ReflectFilterBar } from "@/components/ReflectFilterBar";
import { ReflectTabs } from "@/components/ReflectTabs";
import { NetWorthReportView } from "@/components/NetWorthReportView";
import { loadReflectPage } from "../reflectPage";

export const dynamic = "force-dynamic";

const PATH = "/reflect/net-worth";

/**
 * Net Worth (#246): read-only, derived from transactions at read time.
 * Tracking accounts count, so the account filter offers them too; the
 * category filter doesn't apply to balances and is hidden.
 */
export default async function NetWorthPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { budget, filters, options, report } = await loadReflectPage(searchParams, loadNetWorthReport, {
    includeOffBudget: true,
  });

  return (
    <div className="space-y-300">
      <h1 className="text-h2 text-neutral-800 sm:text-h1">Reflect</h1>
      <ReflectTabs active={PATH} query={reflectQuery(filters)} />
      <ReflectFilterBar path={PATH} filters={filters} options={options} showCategories={false} />
      <NetWorthReportView report={report} currency={budget.currency} />
    </div>
  );
}
