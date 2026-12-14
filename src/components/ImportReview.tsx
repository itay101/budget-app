"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { useIntlLocale } from "@/components/useIntlLocale";
import { useServerAction } from "@/components/useServerAction";

/**
 * The approve queue's actions (#272 / ADR 0019), handed down through
 * context like the flag actions (TransactionFlagsProvider), so the row and
 * the table reach them without more TransactionsTable props. Outside a
 * provider the review controls render nothing.
 */
type ImportReviewState = {
  approveTransactions: (formData: FormData) => Promise<void>;
  unmatchTransaction: (formData: FormData) => Promise<void>;
};

const ImportReviewContext = createContext<ImportReviewState | null>(null);

export function ImportReviewProvider({
  children,
  ...value
}: ImportReviewState & { children: ReactNode }) {
  return (
    <ImportReviewContext.Provider value={value}>{children}</ImportReviewContext.Provider>
  );
}

const noop = () => Promise.resolve();

/** What a row needs to show its review strip. */
export type ImportReviewRow = {
  id: string;
  approved: boolean;
  matched: boolean;
  importedDate: string | null; // ISO
  importedPayeeName: string | null;
};

function formatImportedDate(iso: string, locale: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * The strip an Unapproved row shows at its top: whether it's new or an
 * Import Match (with the file's payee and date), an Approve button, and
 * for a match an Unmatch button. Renders nothing for an approved row.
 */
export function ImportReviewStrip({ row }: { row: ImportReviewRow }) {
  const t = useTranslations("importReview");
  const locale = useIntlLocale();
  const review = useContext(ImportReviewContext);
  const approve = useServerAction(review?.approveTransactions ?? noop);
  const unmatch = useServerAction(review?.unmatchTransaction ?? noop);
  if (!review || row.approved) return null;

  const pending = approve.pending || unmatch.pending;
  const date = row.importedDate ? formatImportedDate(row.importedDate, locale) : "";
  const label = !row.matched
    ? t("imported")
    : row.importedPayeeName
      ? t("matched", { payee: row.importedPayeeName, date })
      : t("matchedNoPayee", { date });

  return (
    <div
      data-testid="import-review"
      className="flex flex-wrap items-center justify-between gap-2 bg-brand-700/5 px-200 py-1 text-small"
    >
      <span className="flex min-w-0 items-center gap-1 text-brand-700">
        <Icon name={row.matched ? "link" : "download"} className="shrink-0 text-[1.1em]" />
        <span className="truncate">{label}</span>
      </span>
      <span className="flex items-center gap-1">
        {row.matched && (
          <button
            type="button"
            onClick={() => unmatch.run({ transactionId: row.id }).catch(() => {})}
            disabled={pending}
            title={t("unmatchTransaction")}
            className="rounded-sm px-2 py-0.5 text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
          >
            {t("unmatch")}
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            approve.run({ transactionIds: JSON.stringify([row.id]) }).catch(() => {})
          }
          disabled={pending}
          aria-label={t("approveTransaction")}
          className="flex items-center gap-1 rounded-sm bg-brand-700 px-2 py-0.5 font-medium text-white hover:bg-brand-700/90 disabled:opacity-50"
        >
          <Icon name="check" className="text-[1.1em]" />
          {t("approve")}
        </button>
      </span>
      {(approve.error || unmatch.error) && (
        <p className="w-full text-danger">{approve.error || unmatch.error}</p>
      )}
    </div>
  );
}

/**
 * The bar above the list while any Unapproved row is on the page: the
 * count and "Approve all" for those rows.
 */
export function ApproveAllBar({ transactionIds }: { transactionIds: string[] }) {
  const t = useTranslations("importReview");
  const review = useContext(ImportReviewContext);
  const approve = useServerAction(review?.approveTransactions ?? noop);
  if (!review || transactionIds.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-700/30 bg-brand-700/5 px-200 py-2 text-body">
      <span className="font-medium text-neutral-800">
        {t("waiting", { count: transactionIds.length })}
      </span>
      <button
        type="button"
        onClick={() =>
          approve.run({ transactionIds: JSON.stringify(transactionIds) }).catch(() => {})
        }
        disabled={approve.pending}
        className="flex items-center gap-1 rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-700/90 disabled:opacity-50"
      >
        <Icon name="done_all" className="text-[1.1em]" />
        {t("approveAll", { count: transactionIds.length })}
      </button>
      {approve.error && <p className="w-full text-small text-danger">{approve.error}</p>}
    </div>
  );
}
