import { loadAgeOfMoneyReport } from "@/lib/reflect";
import { reflectQuery } from "@/lib/reflectFilters";
import { ReflectFilterBar } from "@/components/ReflectFilterBar";
import { ReflectTabs } from "@/components/ReflectTabs";
import { AgeOfMoneyReportView } from "@/components/AgeOfMoneyReportView";
import { loadReflectPage } from "../reflectPage";

export const dynamic = "force-dynamic";

const PATH = "/reflect/age-of-money";

/**
 * Age of Money (#246): read-only, derived from transactions at read time.
 * It covers the budget's cash as a whole, so only the date range applies;
 * the account and category filters are hidden.
 */
export default async function AgeOfMoneyPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { filters, options, report } = await loadReflectPage(searchParams, loadAgeOfMoneyReport);

  return (
    <div className="space-y-300">
      <h1 className="text-h2 text-neutral-800 sm:text-h1">Reflect</h1>
      <ReflectTabs active={PATH} query={reflectQuery(filters)} />
      <ReflectFilterBar path={PATH} filters={filters} options={options} showAccounts={false} showCategories={false} />
      <AgeOfMoneyReportView report={report} />
    </div>
  );
}
