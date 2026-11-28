import Link from "next/link";
import { ActivityLink } from "@/components/ActivityLink";
import { formatMilliunits } from "@/lib/money";
import { monthDateRange, parseBudgetMonth } from "@/lib/budgetMonth";
import { FILTER_PARAMS, UNCATEGORIZED } from "@/lib/transactionFilters";
import type { UncategorizedRow } from "@/lib/uncategorized";

/**
 * The locked Uncategorized system group pinned at the top of `/budget`
 * (#225). One read-only row: no Target, no assigning, no Move Money. The
 * name and Activity link to this month's uncategorized transactions; a
 * positive Available is grey (not green) because that money can't be spent
 * until it's categorized.
 */
export function UncategorizedSection({
  row,
  month,
  currency,
}: {
  row: UncategorizedRow;
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  currency: string;
}) {
  const { from, to } = monthDateRange(parseBudgetMonth(month)!);
  const listHref = `/accounts/all?${new URLSearchParams({
    [FILTER_PARAMS.category]: UNCATEGORIZED,
    [FILTER_PARAMS.dateFrom]: from,
    [FILTER_PARAMS.dateTo]: to,
  }).toString()}`;

  const needLabel =
    row.transactionCount === 1
      ? "1 need a category"
      : `${row.transactionCount} need a category`;

  return (
    <div data-testid="uncategorized-section">
      <div className="bg-neutral-100 px-200 py-1.5 text-small font-semibold uppercase tracking-wide text-neutral-600">
        Uncategorized
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-b border-neutral-100 px-200 py-3 text-body sm:grid-cols-budget sm:items-center sm:gap-2 sm:py-2 lg:grid-cols-budget-targets lg:gap-x-4">
        <div className="col-span-2 sm:col-span-1">
          <Link
            href={listHref}
            title="Show this month's uncategorized transactions"
            className="font-medium text-neutral-800 hover:underline"
          >
            Uncategorized
          </Link>
          {row.transactionCount > 0 && (
            <p className="text-small text-neutral-600">{needLabel}</p>
          )}
        </div>
        {/* Target column: empty — Uncategorized can't have a Target. */}
        <div className="hidden lg:block" aria-hidden="true" />
        <div className="col-span-2 sm:col-span-1 sm:text-right">
          <div className="text-small text-neutral-600 sm:hidden">Budgeted</div>
          <span
            title="Categorize these transactions instead of budgeting here"
            className="inline-block px-1 py-0.5 text-neutral-500"
          >
            —
          </span>
        </div>
        <div className="text-neutral-800 sm:col-span-1 sm:text-right">
          <div className="text-small text-neutral-600 sm:hidden">Activity</div>
          <ActivityLink
            categoryId={UNCATEGORIZED}
            month={month}
            amount={row.activity}
            currency={currency}
          />
        </div>
        <div className="sm:col-span-1 sm:text-right">
          <div className="text-small text-neutral-600 sm:hidden">Available</div>
          <span
            className={
              "inline-block w-full px-1 py-0.5 text-right font-medium " +
              (row.available < 0 ? "text-danger" : "text-neutral-600")
            }
          >
            {formatMilliunits(row.available, currency)}
          </span>
        </div>
      </div>
    </div>
  );
}
