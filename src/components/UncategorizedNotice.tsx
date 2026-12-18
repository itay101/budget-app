import Link from "next/link";
import { useTranslations } from "next-intl";
import { activityTransactionsHref } from "@/components/ActivityLink";
import { Icon } from "@/components/Icon";
import { formatMilliunitsLtr } from "@/lib/money";
import type { UncategorizedRow } from "@/lib/budget";
import { FILTER_PARAMS, UNCATEGORIZED } from "@/lib/transactionFilters";
import { uncategorizedNoticeTone } from "@/lib/uncategorizedRow";

const TONE_CLASS = {
  danger: "bg-target-overspent-bg text-target-overspent-fg",
  warning: "bg-target-underfunded-bg text-target-underfunded-fg",
} as const;

/**
 * Uncategorized money on the budget page (#182, #225), shown as a notice
 * above the filters rather than a group in the table (#292): sorting
 * transactions is a to-do, not a category to budget in. It says how many
 * of this month's transactions need a category and how much money sits
 * there, and links to the list. The money counts exactly as before (ADR
 * 0009); only where it shows changed. The page renders this whenever
 * showUncategorizedRow says so, under every quick filter.
 */
export function UncategorizedNotice({
  row,
  month,
  currency,
}: {
  /** Null when the month has nothing to show (#182). */
  row: UncategorizedRow | null;
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  currency: string;
}) {
  const t = useTranslations("budget.uncategorized");
  if (!row) return null;
  // With nothing this month, the money came from earlier months, so the
  // link drops the date range.
  const href =
    row.count > 0
      ? activityTransactionsHref(UNCATEGORIZED, month)
      : `/accounts/all?${new URLSearchParams({ [FILTER_PARAMS.category]: UNCATEGORIZED }).toString()}`;
  const amount = formatMilliunitsLtr(Math.abs(row.available), currency);
  const amountLine =
    row.available > 0
      ? t("waiting", { amount })
      : row.available < 0
        ? t("overspent", { amount })
        : null;
  const tone = uncategorizedNoticeTone(row.available, row.cashOverspending, row.creditOverspending);

  return (
    <section
      aria-label={t("name")}
      className={`flex flex-wrap items-center gap-x-200 gap-y-2 rounded-lg px-200 py-2 text-body ${TONE_CLASS[tone]}`}
    >
      <Icon name="sell" />
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">{t("name")}</strong>
        {row.count > 0 && (
          <>
            <span aria-hidden="true"> · </span>
            <span>{t("nudge", { count: row.count })}</span>
          </>
        )}
        {amountLine && (
          <>
            <span aria-hidden="true"> · </span>
            <span>{amountLine}</span>
          </>
        )}
      </p>
      <Link
        href={href}
        className="rounded-full border border-current/25 bg-neutral-0 px-3 py-1 text-small font-medium hover:bg-neutral-50"
      >
        {t("categorize")}
      </Link>
    </section>
  );
}
