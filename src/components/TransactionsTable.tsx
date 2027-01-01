"use client";

// fallow-ignore-file complexity
// Register UI was already a large interactive table; Transfer wiring (#223)
// adds branches that push CRAP over the audit gate without changing the
// component's job. Split in a follow-up if the register is redesigned.

import { Fragment, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { formatMilliunits, formatMilliunitsLtr, milliunitsToInput } from "@/lib/money";
import { useIntlLocale } from "@/components/useIntlLocale";
import {
  amountFromDraft,
  applyPayeeChange,
  draftAmountInput,
  type Draft,
} from "@/lib/transactionDraft";
import { todayISODate } from "@/lib/dateRange";
import { SCHEDULE_FREQUENCIES } from "@/lib/scheduleOccurrences";
import { MoneyInput } from "@/components/MoneyInput";
import { CategoryOptions } from "@/components/CategoryOptions";
import { Icon } from "@/components/Icon";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { CategoryFilter } from "@/components/CategoryFilter";
import { FlowFilter } from "@/components/FlowFilter";
import { FlagFilter } from "@/components/FlagFilter";
import {
  BulkFlagButton,
  FlagMark,
  TransactionFlagButton,
} from "@/components/FlagPicker";
import { MemoFilter } from "@/components/MemoFilter";
import { usePopover } from "@/components/usePopover";
import { useTransactionFilters } from "@/components/useTransactionFilters";
import { useReconciliation } from "@/components/ReconciliationContext";
import { ImportTransactionsModal } from "@/components/ImportTransactionsModal";
import { ApproveAllBar, ImportReviewStrip } from "@/components/ImportReview";
import { useServerAction } from "@/components/useServerAction";
import { PayeeSuggestions } from "@/components/PayeeSuggestions";
import type { AccountType } from "@/lib/accountTypes";
import type { FlagColor } from "@prisma/client";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import {
  parseTransferPayeeName,
  transferCategoryRule,
  transferPayeeName,
} from "@/lib/transfers";
import {
  blankSplitLine,
  splitLineAmount,
  splitLineDraftFrom,
  splitLinesError,
  splitLinesFormValue,
  SPLIT_CATEGORY_VALUE,
  type SplitLineDraft,
} from "@/lib/splitLines";
import { SplitLineListRow, SplitLinesEditor, SplitLinesToggle } from "@/components/SplitLinesEditor";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

type CategoryOption = { id: string; name: string };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };
type TransferAccountOption = { id: string; name: string; onBudget: boolean };

type ClearedStatus = "UNCLEARED" | "CLEARED" | "RECONCILED";

type TransactionRowData = {
  id: string;
  date: string; // ISO string
  payeeName: string;
  categoryId: string;
  memo: string;
  amount: number; // milliunits
  cleared: ClearedStatus;
  accountName?: string;
  accountOnBudget?: boolean;
  transferTransactionId: string | null;
  transferOtherAccountName: string | null;
  flag: FlagColor | null;
  splitLines: SplitLineInput[];
  splitParentId: string | null;
  splitCounterpartAccountName: string | null;
  approved: boolean;
  matched: boolean;
  importedDate: string | null; // ISO string
  importedPayeeName: string | null;
};

// The shape TransactionsTable takes each transaction in, close to what a
// `prisma.transaction.findMany` with a `payee` include (and `account` when
// `showAccount` is set) returns - so both accounts/[id]/page.tsx and
// accounts/all/page.tsx can hand over their query results directly instead
// of each independently re-deriving the same
// {id, date, payeeName, categoryId, memo, amount, cleared} row shape (#48).
export type TransactionInput = {
  id: string;
  date: Date;
  payee: { name: string } | null;
  categoryId: string | null;
  memo: string | null;
  amount: number;
  cleared: ClearedStatus;
  transferTransactionId?: string | null;
  transferOtherAccountName?: string | null;
  account?: { name: string; onBudget?: boolean };
  flag?: FlagColor | null;
  // #244 / ADR 0016. A split's lines, in entry order.
  splitLines?: SplitLineInput[];
  // Set on a line listed as its own row (a category filter): its split.
  splitParentId?: string | null;
  // Set on a split Transfer line's counterpart: the split's account, which
  // is where it's edited.
  splitCounterpartAccountName?: string | null;
  // #272 / ADR 0019: the approve queue. Absent means approved.
  approved?: boolean;
  matched?: boolean;
  importedDate?: Date | null;
  importedPayeeName?: string | null;
};

export type SplitLineInput = {
  id: string;
  categoryId: string | null;
  memo: string | null;
  amount: number;
  transferAccountId: string | null;
  transferAccountName: string | null;
};

function toRowData(t: TransactionInput): TransactionRowData {
  return {
    id: t.id,
    date: t.date.toISOString(),
    payeeName: t.payee?.name ?? "",
    categoryId: t.categoryId ?? "",
    memo: t.memo ?? "",
    amount: t.amount,
    cleared: t.cleared,
    accountName: t.account?.name,
    accountOnBudget: t.account?.onBudget,
    transferTransactionId: t.transferTransactionId ?? null,
    transferOtherAccountName: t.transferOtherAccountName ?? null,
    flag: t.flag ?? null,
    splitLines: t.splitLines ?? [],
    splitParentId: t.splitParentId ?? null,
    splitCounterpartAccountName: t.splitCounterpartAccountName ?? null,
    approved: t.approved ?? true,
    matched: t.matched ?? false,
    importedDate: t.importedDate?.toISOString() ?? null,
    importedPayeeName: t.importedPayeeName ?? null,
  };
}

/** A split's saved lines as editor drafts, or null when it isn't split (#244). */
function splitDraftsFrom(t: TransactionRowData): SplitLineDraft[] | null {
  return t.splitLines.length > 0 ? t.splitLines.map(splitLineDraftFrom) : null;
}

/** The first two lines when a transaction is split: what it had, and a blank. */
function startSplit(draft: Draft): SplitLineDraft[] {
  const categoryId = draft.categoryId === SPLIT_CATEGORY_VALUE ? "" : draft.categoryId;
  return [{ ...blankSplitLine(), categoryId, inflow: draft.inflow, outflow: draft.outflow }, blankSplitLine()];
}

/** Why the split can't be saved yet, or null (lines sum to the total). */
function splitSaveError(lines: SplitLineDraft[] | null, total: number): UserErrorInfo | null {
  if (!lines) return null;
  return splitLinesError(total, lines.map((line) => ({ amount: splitLineAmount(line) })));
}

function draftFrom(t: TransactionRowData): Draft {
  return {
    date: t.date.slice(0, 10),
    payeeName: t.payeeName,
    categoryId: t.categoryId,
    memo: t.memo,
    inflow: t.amount > 0 ? milliunitsToInput(t.amount) : "",
    outflow: t.amount < 0 ? milliunitsToInput(-t.amount) : "",
  };
}

// The blank draft a new-transaction row (#34) starts from - today's date,
// everything else empty, same shape TransactionRow already edits.
/** The server action behind ADR 0047's filled-in card payment. */
export type SuggestCardPayment = (
  formData: FormData,
) => Promise<{ amount: number; direction: "inflow" | "outflow" } | null>;

function blankDraft(): Draft {
  return {
    date: todayISODate(),
    payeeName: "",
    categoryId: "",
    memo: "",
    inflow: "",
    outflow: "",
  };
}

function categoryNameFor(
  categoryGroups: GroupOption[],
  categoryId: string,
): string | null {
  for (const group of categoryGroups) {
    const match = group.categories.find((c) => c.id === categoryId);
    if (match) return match.name;
  }
  return null;
}

// e.g. "August 21, 2026" - the date-group header shown on mobile,
// YNAB-style, ahead of each run of same-day transactions.
function formatGroupDate(iso: string, locale: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(locale, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

const inputClass =
  "w-full rounded-sm border border-transparent bg-transparent px-1 py-0.5 text-body hover:border-neutral-200 focus:border-brand-700 focus:bg-neutral-0 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

// The trailing column is icon-only actions (flag #245/reconcile/kebab)
// rather than a labeled field, so it's sized to just fit those three buttons - not the
// ~150px a labeled column would need - leaving the rest of the row to the
// fields. A dirty row's Cancel/Save go in a strip below the fields
// instead of widening this column for that transient case.
// The leading column is the bulk-select checkbox (#41) - just wide enough
// for the input itself, desktop-only (mobile selects from the summary row
// instead, see TransactionRow).
const GRID_COLS_WITH_ACCOUNT =
  "md:grid-cols-[28px_130px_110px_1fr_1fr_1fr_100px_100px_104px]";
const GRID_COLS = "md:grid-cols-[28px_130px_1fr_1fr_1fr_100px_100px_104px]";

export function TransactionsTable({
  transactions,
  totalCount,
  categoryGroups,
  payeeNames,
  payeeLastCategory,
  transferAccounts = [],
  accountOnBudget = true,
  createTransaction,
  createScheduledTransaction,
  updateTransaction,
  deleteTransaction,
  deleteTransactions,
  reconcileTransaction,
  unreconcileTransaction,
  listTransferLinkCandidates,
  suggestCardPayment,
  checkImportDuplicates,
  importTransactions,
  saveSplitTransaction,
  columnDetection,
  showAccount = false,
  currency = "USD",
  accountBalance,
  accountId,
  accountType,
}: {
  transactions: TransactionInput[];
  // Unfiltered transaction count for the account/budget this table shows -
  // used only for the "Showing X of Y" summary and to tell "no transactions
  // at all" apart from "none match the filters" (#24: `transactions` itself
  // now arrives already filtered by the server-side query).
  totalCount: number;
  categoryGroups: GroupOption[];
  payeeNames: string[];
  // Per-payee default category (#88): the categoryId of that payee's most
  // recent categorized transaction, keyed by payee name (same key space as
  // `payeeNames`) - used to auto-fill a row's category as soon as its
  // payee is set, as long as the row doesn't already have one.
  payeeLastCategory: Record<string, string>;
  // Open accounts for the Transfers section of the payee picker (#138).
  transferAccounts?: TransferAccountOption[];
  // This account's onBudget flag — used with transferAccounts to decide
  // whether a Transfer draft needs a category.
  accountOnBudget?: boolean;
  // Only passed (together with `accountId`) on the single-account page
  // (#34) - accounts/all has no single implicit account for a new
  // transaction to land on, so "Add Transaction" doesn't render there.
  createTransaction?: (formData: FormData) => Promise<void>;
  // #243: the new-transaction row saves a Scheduled Transaction instead
  // when Repeat isn't "Never" or the date is after today. Single-account
  // only, like createTransaction.
  createScheduledTransaction?: (formData: FormData) => Promise<void>;
  updateTransaction: (formData: FormData) => Promise<void>;
  deleteTransaction: (formData: FormData) => Promise<void>;
  // Bulk delete (#41) for the "Delete N selected" action - takes a
  // "transactionIds" JSON array instead of deleteTransaction's single
  // "transactionId".
  deleteTransactions: (formData: FormData) => Promise<void>;
  reconcileTransaction: (formData: FormData) => Promise<void>;
  unreconcileTransaction: (formData: FormData) => Promise<void>;
  /** ADR 0047: what a new card payment fills in, from the server. */
  suggestCardPayment?: SuggestCardPayment;
  listTransferLinkCandidates?: (
    formData: FormData,
  ) => Promise<{ id: string; date: string; amount: number; memo: string | null }[]>;
  // File Import (#35) - same single-account-only gating as
  // createTransaction/accountId above, since a bulk import also needs one
  // implicit destination account.
  checkImportDuplicates?: (formData: FormData) => Promise<boolean[]>;
  importTransactions?: (formData: FormData) => Promise<void>;
  // Saves a split transaction (#244): offered as "Split" in the category
  // picker when passed.
  saveSplitTransaction?: (formData: FormData) => Promise<void>;
  showAccount?: boolean;
  currency?: string;
  // The owning account's live cached balance (#31) - only passed on the
  // single-account page, where it drives the pinned reconciliation bar
  // rendered above the table. Omitted on accounts/all, where "the account
  // total" isn't a single number and reconciliation doesn't apply.
  accountBalance?: number;
  accountId?: string;
  // The owning account's type (#35) - only used to default File Import's
  // "flip sign" toggle for a Credit Card account, where a statement's
  // "charge amount" column is conventionally reported as a positive number
  // even though it's an outflow. Omitted wherever accountId/accountBalance
  // are, for the same single-account-only reason.
  accountType?: AccountType;
  // Whether File Import may ask AI to detect columns (#197) - false unless
  // the server has an AI Gateway credential.
  columnDetection?: boolean;
}) {
  const t = useTranslations();
  const dateLocale = useIntlLocale();
  const gridCols = showAccount ? GRID_COLS_WITH_ACCOUNT : GRID_COLS;

  // The rows this table actually renders - mapped once from the raw
  // `transactions` prop (see TransactionInput/toRowData above) rather than
  // asking every caller to pre-shape its own copy. Memoized so its identity
  // only changes when `transactions` itself does, same as the prop it
  // replaces - the pruning effect below depends on that.
  const rows = useMemo(() => transactions.map(toRowData), [transactions]);
  // #272: the Unapproved rows on this page, for "Approve all".
  const unapprovedIds = useMemo(
    () => rows.filter((r) => !r.approved).map((r) => r.id),
    [rows],
  );

  // Whether the blank "Add Transaction" row is currently open above the
  // list (#34). Only meaningful when createTransaction/accountId were
  // passed in - the button that sets this is hidden otherwise.
  const [addingNew, setAddingNew] = useState(false);
  // #243: the new row's Repeat choice, picked in the toolbar while the row
  // is open ("" = Never).
  const [repeat, setRepeat] = useState("");

  // Whether the File Import modal (#35) is open. Same gating as
  // addingNew - only meaningful when importTransactions/accountId were
  // passed in.
  const [importOpen, setImportOpen] = useState(false);

  // The bulk-select checkboxes' current selection (#41), by transaction id.
  // Pruned below whenever the (filtered) transaction list changes, so a
  // selection can't outlive rows that scrolled out of the current filter or
  // were just deleted.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const {
    run: runBulkDelete,
    pending: bulkDeletePending,
    error: bulkDeleteError,
  } = useServerAction(deleteTransactions);

  // A split line listed under a category filter (#244) isn't a
  // transaction of its own, so it can't be selected.
  const selectableRows = useMemo(() => rows.filter((t) => !t.splitParentId), [rows]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const visibleIds = new Set(selectableRows.map((t) => t.id));
      const next = new Set([...prev].filter((id) => visibleIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableRows]);

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const allSelected = selectableRows.length > 0 && selectedIds.size === selectableRows.length;

  function toggleSelectAll() {
    setSelectedIds(allSelected ? new Set() : new Set(selectableRows.map((t) => t.id)));
  }

  async function handleBulkDelete() {
    const count = selectedIds.size;
    if (count === 0) return;
    if (
      !window.confirm(t("transactions.bulkDeleteConfirm", { count }))
    ) {
      return;
    }
    try {
      await runBulkDelete({
        transactionIds: JSON.stringify([...selectedIds]),
      });
      setSelectedIds(new Set());
    } catch {
      // error is surfaced via bulkDeleteError
    }
  }

  const searchParams = useSearchParams();
  const {
    dateFrom,
    dateTo,
    preset: activePreset,
    category: categoryFilter,
    flow: flowFilter,
    flag: flagFilter,
    memoFilter,
    hasActiveFilters,
    isPending,
    setMemoFilter,
    clearAllFilters,
    handlePresetChange,
    handleDateFromChange,
    handleDateToChange,
    clearDateFilter,
    handleCategoryChange,
    handleFlowChange,
    handleFlagChange,
  } = useTransactionFilters(searchParams);

  // Consecutive transactions sharing a calendar day get one date-group
  // header between them on mobile (transactions already arrive sorted by
  // date, newest first) - the desktop table still shows a Date column on
  // every row instead, so these headers only render below md.
  let lastDateKey: string | null = null;

  return (
    <div
      className={
        "space-y-2" + (isPending ? " opacity-60 transition-opacity" : "")
      }
    >
      {accountBalance !== undefined && (
        <ReconciliationBar balance={accountBalance} currency={currency} />
      )}

      {importOpen &&
        checkImportDuplicates &&
        importTransactions &&
        accountId && (
          <ImportTransactionsModal
            accountId={accountId}
            accountType={accountType}
            columnDetection={columnDetection}
            currency={currency}
            checkImportDuplicates={checkImportDuplicates}
            importTransactions={importTransactions}
            onClose={() => setImportOpen(false)}
          />
        )}

      {/* Toolbar: "Add Transaction" (#34) on the left, opening a blank
          expanded row at the top of the table; the filter bar (memo/payee
          search #22, category #20, flow #21, date range #19) on the right.
          A "Clear filters" button appears whenever any filter is active,
          both as the indicator that the list is currently filtered and as
          the one-click way to reset all four at once. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {createTransaction && accountId ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAddingNew(true)}
              disabled={addingNew}
              className="flex items-center gap-1 rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Icon name="add" className="text-[1.1em]" />
              {t("transactions.add")}
            </button>
            {addingNew && createScheduledTransaction && (
              <RepeatSelect value={repeat} onChange={setRepeat} />
            )}
            {checkImportDuplicates && importTransactions && (
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="flex items-center gap-1 rounded-sm border border-neutral-200 px-2 py-1 text-small font-medium text-neutral-700 hover:bg-neutral-100"
              >
                <Icon name="upload_file" className="text-[1.1em]" />
                {t("transactions.fileImport")}
              </button>
            )}
          </div>
        ) : (
          <div />
        )}
        {/* Left-aligned below md, where the filters wrap onto their own
            lines under the toolbar; right-aligned beside it on desktop. */}
        <div className="flex flex-wrap items-center justify-start gap-2 md:justify-end">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="flex items-center gap-1 rounded-sm border border-neutral-200 px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
            >
              <Icon name="filter_alt_off" className="text-[1.1em]" />
              {t("transactions.clearFilters")}
            </button>
          )}
          <MemoFilter value={memoFilter} onChange={setMemoFilter} />
          <CategoryFilter
            categoryGroups={categoryGroups}
            value={categoryFilter}
            onChange={handleCategoryChange}
          />
          <FlowFilter value={flowFilter} onChange={handleFlowChange} />
          <FlagFilter value={flagFilter ?? ""} onChange={handleFlagChange} />
          <DateRangeFilter
            dateFrom={dateFrom}
            dateTo={dateTo}
            activePreset={activePreset}
            onPresetChange={handlePresetChange}
            onDateFromChange={handleDateFromChange}
            onDateToChange={handleDateToChange}
            onClear={clearDateFilter}
          />
        </div>
      </div>

      <ApproveAllBar transactionIds={unapprovedIds} />

      {/* Bulk action bar (#41) - appears once any row's checkbox is
          checked, either from a row itself (mobile summary or desktop
          editor) or the header's "select all". Sits in place of, rather
          than alongside, the toolbar's own affordances so it's unambiguous
          which action a click applies to while a selection is active. */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-700/30 bg-brand-700/5 px-200 py-2 text-body">
          <span className="font-medium text-neutral-800">
            {t("transactions.selected", { count: selectedIds.size })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              disabled={bulkDeletePending}
              className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
            >
              {t("transactions.clearSelection")}
            </button>
            <BulkFlagButton
              transactionIds={[...selectedIds]}
              onDone={() => setSelectedIds(new Set())}
            />
            <button
              type="button"
              onClick={handleBulkDelete}
              disabled={bulkDeletePending}
              className="flex items-center gap-1 rounded-sm bg-danger px-2 py-1 text-small font-medium text-white hover:bg-danger/90 disabled:opacity-50"
            >
              <Icon name="delete" className="text-[1.1em]" />
              {bulkDeletePending
                ? t("transactions.deleting")
                : t("transactions.deleteCount", { count: selectedIds.size })}
            </button>
          </div>
          {bulkDeleteError && (
            <p className="w-full text-small text-danger">{bulkDeleteError}</p>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-0">
        {/* #138: Transfers section — other open accounts as Transfer: labels. */}
        <PayeeSuggestions
          id="payee-suggestions"
          payeeNames={payeeNames}
          transferAccounts={transferAccounts}
          excludeAccountId={accountId}
        />

        <div
          className={`hidden gap-2 border-b border-neutral-200 bg-neutral-100 px-200 py-2 text-small font-medium uppercase tracking-wide text-neutral-600 md:grid ${gridCols}`}
        >
          <div className="flex items-center">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleSelectAll}
              disabled={selectableRows.length === 0}
              aria-label={t("transactions.selectAll")}
              className="h-4 w-4 rounded-sm border-neutral-300 text-brand-700 focus:ring-brand-700"
            />
          </div>
          <div>{t("transactions.columns.date")}</div>
          {showAccount && <div>{t("transactions.columns.account")}</div>}
          <div>{t("transactions.columns.payee")}</div>
          <div>{t("transactions.columns.category")}</div>
          <div>{t("transactions.columns.memo")}</div>
          <div className="text-end">{t("transactions.columns.inflow")}</div>
          <div className="text-end">{t("transactions.columns.outflow")}</div>
          <div />
        </div>

        {addingNew && createTransaction && accountId && (
          <NewTransactionRow
            accountId={accountId}
            accountOnBudget={accountOnBudget}
            categoryGroups={categoryGroups}
            payeeLastCategory={payeeLastCategory}
            transferAccounts={transferAccounts}
            createTransaction={createTransaction}
            saveSplitTransaction={saveSplitTransaction}
            createScheduledTransaction={createScheduledTransaction}
            repeat={repeat}
            onRepeatChange={setRepeat}
            listTransferLinkCandidates={listTransferLinkCandidates}
            suggestCardPayment={suggestCardPayment}
            gridCols={gridCols}
            currency={currency}
            onClose={() => {
              setAddingNew(false);
              setRepeat("");
            }}
          />
        )}

        {rows.map((row) => {
          const dateKey = row.date.slice(0, 10);
          const showDateHeader = dateKey !== lastDateKey;
          lastDateKey = dateKey;

          return (
            <Fragment key={row.id}>
              {showDateHeader && (
                <div className="border-b border-neutral-100 bg-neutral-100 px-200 py-1.5 text-small font-semibold text-neutral-600 md:hidden">
                  {formatGroupDate(row.date, dateLocale)}
                </div>
              )}
              {row.splitParentId ? (
                <SplitLineListRow
                  date={row.date}
                  payeeName={row.payeeName}
                  accountName={showAccount ? row.accountName : undefined}
                  categoryName={categoryNameFor(categoryGroups, row.categoryId) ?? t("budget.uncategorized.name")}
                  memo={row.memo}
                  amount={row.amount}
                  currency={currency}
                  onShowSplit={() => handleCategoryChange("")}
                />
              ) : (
              <TransactionRow
                transaction={row}
                ownAccountId={accountId}
                saveSplitTransaction={saveSplitTransaction}
                accountOnBudget={accountOnBudget}
                categoryGroups={categoryGroups}
                payeeLastCategory={payeeLastCategory}
                transferAccounts={transferAccounts}
                updateTransaction={updateTransaction}
                deleteTransaction={deleteTransaction}
                reconcileTransaction={reconcileTransaction}
                unreconcileTransaction={unreconcileTransaction}
                showAccount={showAccount}
                gridCols={gridCols}
                currency={currency}
                selected={selectedIds.has(row.id)}
                onToggleSelected={() => toggleSelected(row.id)}
                selectionDisabled={bulkDeletePending}
              />
              )}
            </Fragment>
          );
        })}

        {rows.length === 0 && (
          <div className="px-200 py-300 text-body text-neutral-600">
            {totalCount === 0
              ? t("transactions.noTransactions")
              : t("transactions.noMatches")}
          </div>
        )}
      </div>

      {/* Result summary + a second "Clear filters" affordance at the end of
          the table, so it's still in reach after scrolling a long list. */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-small text-neutral-600">
          <span>
            {t("transactions.showing", { shown: rows.length, total: totalCount })}
          </span>
          <button
            type="button"
            onClick={clearAllFilters}
            className="font-medium text-brand-700 hover:underline"
          >
            {t("transactions.clearFilters")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * How often the transaction being added repeats (#243). It sits in the
 * toolbar beside "Add Transaction" while the new row is open, rather than
 * inside the row, so the row keeps a single select (its category).
 */
function RepeatSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations();
  return (
    <label className="flex items-center gap-1 text-small text-neutral-600">
      <span>{t("transactions.repeat")}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-sm border border-neutral-200 bg-neutral-0 px-1 py-1 text-small"
      >
        <option value="">{t("transactions.never")}</option>
        {SCHEDULE_FREQUENCIES.filter((f) => f.value !== "ONCE").map((f) => (
          <option key={f.value} value={f.value}>
            {t(`frequencies.${f.value}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The pinned row shown above the transactions table while reconciling an
 * account (#31) - entered via `ReconcileButton` answering "No" to the
 * proposed total. Tracks the live gap between the statement amount the
 * user entered and `account.balance`, which keeps moving as transactions
 * are added/edited/deleted on the account (those all go through
 * revalidatePath, so `balance` here is always current). Renders nothing
 * once reconciling hasn't been started, or outside a ReconciliationProvider
 * (accounts/all's table never passes `accountBalance`, so this never
 * mounts there).
 */
function ReconciliationBar({
  balance,
  currency,
}: {
  balance: number;
  currency: string;
}) {
  const t = useTranslations();
  const reconciliation = useReconciliation();
  const { run, pending, error } = useServerAction(
    reconciliation?.reconcileAccount ?? (async () => {}),
  );

  if (!reconciliation || reconciliation.statementAmount === null) return null;

  const { accountId, statementAmount, cancelReconciling } = reconciliation;
  const gap = statementAmount - balance;
  const matched = gap === 0;

  async function handleReconcile() {
    try {
      await run({ accountId });
      cancelReconciling();
    } catch {
      // error is surfaced via `error` below
    }
  }

  // #242: square the gap up with a balance adjustment, then reconcile. The
  // server recomputes the gap and refuses if it no longer equals this one.
  async function handleAdjustAndReconcile() {
    const confirmed = window.confirm(
      t("reconcile.adjustConfirm", { amount: formatMilliunitsLtr(gap, currency) }),
    );
    if (!confirmed) return;
    try {
      await run({
        accountId,
        statementAmount: String(statementAmount),
        expectedAdjustment: String(gap),
      });
      cancelReconciling();
    } catch {
      // error is surfaced via `error` below
    }
  }

  function handleCancel() {
    if (window.confirm(t("reconcile.stopConfirm"))) {
      cancelReconciling();
    }
  }

  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-200 py-2 text-body " +
        (matched
          ? "border-success/30 bg-success/10 text-success"
          : "border-warning/30 bg-warning/10 text-neutral-800")
      }
    >
      <div className="flex items-center gap-2">
        <Icon
          name={matched ? "check_circle" : "sync_problem"}
          className="text-[1.1em]"
        />
        {matched ? (
          <span className="font-medium">{t("reconcile.matched")}</span>
        ) : (
          <span>
            {t.rich("reconcile.gap", {
              amount: formatMilliunits(gap, currency),
              strong: (chunks) => (
                <span className="font-semibold" dir="ltr">
                  {chunks}
                </span>
              ),
            })}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {matched && (
          <button
            type="button"
            onClick={handleReconcile}
            disabled={pending}
            className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? t("reconcile.pending") : t("reconcile.button")}
          </button>
        )}
        {!matched && (
          <button
            type="button"
            onClick={handleAdjustAndReconcile}
            disabled={pending}
            className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? t("reconcile.pending") : t("reconcile.adjust")}
          </button>
        )}
        <button
          type="button"
          onClick={handleCancel}
          disabled={pending}
          className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
        >
          {t("common.cancel")}
        </button>
      </div>
      {error && <p className="w-full text-small text-danger">{error}</p>}
    </div>
  );
}

function transferCategoryMode(
  payeeName: string,
  accountOnBudget: boolean,
  transferAccounts: TransferAccountOption[],
): "none" | "required" | "ordinary" {
  const otherName = parseTransferPayeeName(payeeName);
  if (!otherName) return "ordinary";
  const other = transferAccounts.find((a) => a.name === otherName);
  if (!other) return "ordinary";
  return transferCategoryRule(accountOnBudget, other.onBudget).from;
}

function TransactionRow({
  transaction,
  ownAccountId,
  saveSplitTransaction,
  accountOnBudget,
  categoryGroups,
  payeeLastCategory,
  transferAccounts,
  updateTransaction,
  deleteTransaction,
  reconcileTransaction,
  unreconcileTransaction,
  showAccount,
  gridCols,
  currency,
  selected,
  onToggleSelected,
  selectionDisabled,
}: {
  transaction: TransactionRowData;
  ownAccountId?: string;
  saveSplitTransaction?: (formData: FormData) => Promise<void>;
  accountOnBudget: boolean;
  categoryGroups: GroupOption[];
  payeeLastCategory: Record<string, string>;
  transferAccounts: TransferAccountOption[];
  updateTransaction: (formData: FormData) => Promise<void>;
  deleteTransaction: (formData: FormData) => Promise<void>;
  reconcileTransaction: (formData: FormData) => Promise<void>;
  unreconcileTransaction: (formData: FormData) => Promise<void>;
  // Bulk-select checkbox state (#41), lifted up to TransactionsTable so a
  // selection survives this row re-rendering (e.g. while it's mid-edit).
  selected: boolean;
  onToggleSelected: () => void;
  selectionDisabled: boolean;
  showAccount: boolean;
  gridCols: string;
  currency: string;
}) {
  const t = useTranslations();
  const updateAction = useServerAction(updateTransaction);
  const splitAction = useServerAction(saveSplitTransaction ?? updateTransaction);
  const deleteAction = useServerAction(deleteTransaction);
  const reconcileAction = useServerAction(reconcileTransaction);
  const unreconcileAction = useServerAction(unreconcileTransaction);
  const pending =
    splitAction.pending ||
    updateAction.pending ||
    deleteAction.pending ||
    reconcileAction.pending ||
    unreconcileAction.pending;
  const error =
    splitAction.error ||
    updateAction.error ||
    deleteAction.error ||
    reconcileAction.error ||
    unreconcileAction.error;

  // On mobile, a transaction shows as a compact YNAB-style summary row
  // until tapped; `expanded` reveals the full editor below it. Desktop
  // ignores this entirely and always shows the editor as a table row.
  const [expanded, setExpanded] = useState(false);

  // `committed` tracks the last-saved state (what the summary row shows,
  // and what Cancel reverts to); `draft` is what's currently in the
  // inputs. Editing only ever touches `draft` - nothing is sent to the
  // server until Submit.
  const [committed, setCommitted] = useState(() => {
    const saved = draftFrom(transaction);
    // A split has no category of its own; the picker shows "Split (N)" (#244).
    return transaction.splitLines.length > 0 ? { ...saved, categoryId: SPLIT_CATEGORY_VALUE } : saved;
  });
  const [draft, setDraft] = useState(committed);

  // #244: a split's lines as saved, and as being edited (null = not split).
  const [committedSplit, setCommittedSplit] = useState(() => splitDraftsFrom(transaction));
  const [splitLines, setSplitLines] = useState(committedSplit);
  const [linesOpen, setLinesOpen] = useState(false);
  // A split Transfer line's counterpart is edited from its split (ADR 0016).
  const locked = transaction.splitCounterpartAccountName !== null;

  // The row's "more actions" menu (currently just Delete) - a small popover
  // off the kebab button, same open/position/outside-click pattern as
  // MoveMoneyPopover.
  const {
    open: menuOpen,
    setOpen: setMenuOpen,
    position: menuPosition,
    triggerRef: menuButtonRef,
    panelRef: menuRef,
  } = usePopover({
    width: 160, // matches the menu's w-40
    align: "right",
  });

  const isDirty =
    draft.date !== committed.date ||
    draft.payeeName !== committed.payeeName ||
    draft.categoryId !== committed.categoryId ||
    draft.memo !== committed.memo ||
    draft.inflow !== committed.inflow ||
    draft.outflow !== committed.outflow ||
    JSON.stringify(splitLines) !== JSON.stringify(committedSplit);

  function patch(fields: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...fields }));
  }

  function handleCategoryChange(value: string) {
    if (value === SPLIT_CATEGORY_VALUE) {
      setSplitLines((lines) => lines ?? startSplit(draft));
      setLinesOpen(true);
    } else {
      setSplitLines(null);
    }
    patch({ categoryId: value });
  }

  function handlePayeeChange(name: string) {
    const onBudget = transaction.accountOnBudget ?? accountOnBudget;
    setDraft((d) => {
      const next = applyPayeeChange(d, name, payeeLastCategory);
      // On↔on / off↔off Transfers clear any category the payee default filled.
      if (transferCategoryMode(name, onBudget, transferAccounts) === "none") {
        return { ...next, categoryId: "" };
      }
      return next;
    });
  }

  function handleCancel() {
    setDraft(committed);
    setSplitLines(committedSplit);
    setLinesOpen(false);
  }

  async function handleSaveSplit(lines: SplitLineDraft[]) {
    try {
      await splitAction.run({
        transactionId: transaction.id,
        date: draft.date,
        payeeName: draft.payeeName,
        memo: draft.memo,
        amount: String(draftAmountInput(draft)),
        lines: splitLinesFormValue(lines),
      });
      setCommitted(draft);
      setCommittedSplit(lines);
      // #258: a saved split folds its lines away; the toggle reopens them.
      setLinesOpen(false);
      setExpanded(false);
    } catch {
      // error is surfaced via splitAction.error
    }
  }

  async function handleSubmit() {
    if (
      transaction.cleared === "RECONCILED" &&
      !window.confirm(t("transactions.reconciledSaveConfirm"))
    ) {
      return;
    }

    if (splitLines) {
      await handleSaveSplit(splitLines);
      return;
    }

    const wasTransfer = Boolean(transaction.transferTransactionId);
    const stillTransfer = Boolean(parseTransferPayeeName(draft.payeeName));
    if (
      wasTransfer &&
      !stillTransfer &&
      !window.confirm(t("transactions.unlinkTransferConfirm"))
    ) {
      return;
    }

    try {
      await updateAction.run({
        transactionId: transaction.id,
        date: draft.date,
        payeeName: draft.payeeName,
        categoryId: draft.categoryId,
        memo: draft.memo,
        amount: String(draftAmountInput(draft)),
        ...(wasTransfer && !stillTransfer
          ? { confirmUnlinkTransfer: "true" }
          : {}),
      });
      setCommitted(draft);
      setCommittedSplit(null);
      setExpanded(false);
    } catch {
      // error is surfaced via updateAction.error
    }
  }

  async function handleDelete() {
    setMenuOpen(false);
    const message = transaction.transferOtherAccountName
      ? t("transactions.deleteTransferConfirm", { account: transaction.transferOtherAccountName })
      : t("transactions.deleteConfirm");
    if (!window.confirm(message)) {
      return;
    }
    try {
      await deleteAction.run({ transactionId: transaction.id });
    } catch {
      // error is surfaced via deleteAction.error
    }
  }

  async function handleReconcile() {
    if (!window.confirm(t("transactions.reconcileConfirm"))) {
      return;
    }
    try {
      await reconcileAction.run({ transactionId: transaction.id });
    } catch {
      // error is surfaced via reconcileAction.error
    }
  }

  async function handleUnreconcile() {
    if (
      !window.confirm(t("transactions.unreconcileConfirm"))
    ) {
      return;
    }
    try {
      await unreconcileAction.run({ transactionId: transaction.id });
    } catch {
      // error is surfaced via unreconcileAction.error
    }
  }

  const categoryName = categoryNameFor(categoryGroups, committed.categoryId);
  const summaryAmount = amountFromDraft(committed);
  const isStartingBalance = transaction.payeeName === STARTING_BALANCE_PAYEE;
  const isReconciled = transaction.cleared === "RECONCILED";
  const rowOnBudget = transaction.accountOnBudget ?? accountOnBudget;
  const categoryMode = transferCategoryMode(
    draft.payeeName,
    rowOnBudget,
    transferAccounts,
  );
  const categoryDisabled = locked || isStartingBalance || categoryMode === "none";
  const categoryDisabledTitle = locked
    ? t("transactions.editFromSplit", { account: transaction.splitCounterpartAccountName ?? "" })
    : isStartingBalance
      ? t("transactions.startingBalanceNoCategory")
      : categoryMode === "none"
        ? t("transactions.transferNoCategory")
        : undefined;
  // #244: Split is offered for anything but a Transfer or Starting Balance.
  const canSplit =
    Boolean(saveSplitTransaction) &&
    !isStartingBalance &&
    !transaction.transferTransactionId &&
    !parseTransferPayeeName(draft.payeeName);
  const splitLabel = splitLines
    ? t("transactions.splitCount", { count: splitLines.length })
    : t("transactions.split");
  const lineTransferAccounts = transferAccounts.filter(
    (a) => a.id !== ownAccountId && a.name !== transaction.accountName,
  );
  // #301: a row still waiting for a category reads amber, like the
  // budget's Uncategorized notice - in the editor and on the phone summary.
  const needsCategory = !categoryDisabled && !splitLines && draft.categoryId === "";
  const committedNeedsCategory =
    !committedSplit &&
    !committed.categoryId &&
    !locked &&
    !isStartingBalance &&
    transferCategoryMode(committed.payeeName, rowOnBudget, transferAccounts) !== "none";
  const splitError = splitSaveError(splitLines, amountFromDraft(draft));
  const saveError = splitError && t(`errors.${splitError.key}`, splitError.values);

  return (
    <div
      className={
        "border-b border-neutral-100 text-body last:border-b-0 " +
        (isDirty ? "bg-brand-700/5" : "")
      }
    >
      <ImportReviewStrip row={transaction} />
      {error && (
        <p className="bg-danger/10 px-200 py-1 text-small text-danger">
          {error}
        </p>
      )}
      {/* Mobile-only: a compact summary row (payee, category pill, amount)
          you tap to open the editor below - the desktop table never shows
          this, it always renders the editor as a normal row instead. The
          bulk-select checkbox (#41) sits outside the tap target itself
          (input can't nest inside a button) with its own click handler so
          checking it doesn't also expand the row. */}
      <div
        className={
          (expanded ? "hidden " : "flex ") +
          "w-full items-start gap-2 px-200 py-3 md:hidden"
        }
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelected}
          disabled={selectionDisabled}
          aria-label={t("transactions.selectOne")}
          className="mt-1 h-4 w-4 shrink-0 rounded-sm border-neutral-300 text-brand-700 focus:ring-brand-700"
        />
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex flex-1 items-start justify-between gap-3 text-start"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1 truncate font-semibold text-neutral-800">
              {isReconciled && (
                <Icon
                  name="lock"
                  label={t("transactions.reconciled")}
                  className="shrink-0 text-[1rem] text-neutral-500"
                />
              )}
              <FlagMark flag={transaction.flag} />
              <span className="truncate">
                {committed.payeeName || t("transactions.noPayee")}
              </span>
            </div>
            <span
              className={
                "mt-1 inline-block max-w-full truncate rounded-full px-2 py-0.5 text-small " +
                (committedNeedsCategory
                  ? "bg-target-underfunded-bg font-medium text-target-underfunded-fg"
                  : "bg-neutral-100 text-neutral-600")
              }
            >
              {committedSplit
                ? t("transactions.splitCount", { count: committedSplit.length })
                : (categoryName ?? t("budget.uncategorized.name"))}
            </span>
          </div>
          <div className="shrink-0 text-end">
            <div
              className={
                "font-medium " +
                (summaryAmount < 0 ? "text-neutral-800" : "text-success")
              }
            >
              <span dir="ltr">{formatMilliunits(summaryAmount, currency)}</span>
            </div>
            {showAccount && (
              <div className="mt-0.5 max-w-40 truncate text-small text-neutral-600">
                {transaction.accountName}
              </div>
            )}
          </div>
        </button>
      </div>

      <div
        className={
          (expanded ? "grid " : "hidden ") +
          // #301: a saved, untouched row stays quiet until hovered.
          (isDirty || menuOpen ? "" : "txn-quiet ") +
          `grid-cols-2 gap-x-3 gap-y-2 px-200 py-3 md:grid md:items-center md:gap-2 md:py-1 ${gridCols}`
        }
      >
        {/* Desktop-only: the bulk-select checkbox (#41) - on mobile,
            selection happens from the collapsed summary row above instead,
            so this stays hidden there rather than duplicating it. */}
        <div className="hidden md:flex md:items-center">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelected}
            disabled={selectionDisabled}
            aria-label={t("transactions.selectOne")}
            className="h-4 w-4 rounded-sm border-neutral-300 text-brand-700 focus:ring-brand-700"
          />
        </div>

        {/* Mobile-only: collapse back to the summary row without needing
            to Cancel or Save first. */}
        <div className="col-span-2 -mb-1 flex justify-end md:hidden">
          <button
            type="button"
            onClick={() => setExpanded(false)}
            title={t("transactions.collapse")}
            className="rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600"
          >
            <Icon
              name="expand_less"
              label={t("transactions.collapse")}
              className="text-[1.1em]"
            />
          </button>
        </div>

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="date" />
          <input
            aria-label={t("transactions.columns.date")}
            type="date"
            value={draft.date}
            onChange={(e) => patch({ date: e.target.value })}
            disabled={locked}
            className={inputClass}
          />
        </div>

        {showAccount && (
          <div className="col-span-2 truncate text-neutral-600 md:col-span-1 md:px-1">
            <span className="me-1 text-small md:hidden">{t("transactions.accountLabel")}</span>
            {transaction.accountName}
          </div>
        )}

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="payee" />
          <input
            aria-label={t("transactions.columns.payee")}
            type="text"
            value={draft.payeeName}
            list="payee-suggestions"
            dir="auto"
            placeholder={t("transactions.columns.payee")}
            onChange={(e) => handlePayeeChange(e.target.value)}
            disabled={locked}
            className={inputClass}
          />
        </div>

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="category" />
          <div className="flex items-center gap-1">
            <CategoryOptions
              ariaLabel={t("transactions.columns.category")}
              groups={categoryGroups}
              value={draft.categoryId}
              onChange={handleCategoryChange}
              disabled={categoryDisabled}
              disabledTitle={categoryDisabledTitle}
              className={
                inputClass +
                (needsCategory
                  ? " font-medium text-target-underfunded-fg [&_optgroup]:text-neutral-800 [&_option]:text-neutral-800"
                  : "")
              }
              splitOption={canSplit || splitLines ? splitLabel : undefined}
            />
            {/* While the split is being edited its lines stay open. */}
            {splitLines && !isDirty && (
              <SplitLinesToggle
                count={splitLines.length}
                open={linesOpen}
                onToggle={() => setLinesOpen((open) => !open)}
              />
            )}
          </div>
        </div>

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="memo" />
          <input
            aria-label={t("transactions.columns.memo")}
            type="text"
            value={draft.memo}
            dir="auto"
            placeholder={t("transactions.columns.memo")}
            onChange={(e) => patch({ memo: e.target.value })}
            disabled={locked}
            className={inputClass}
          />
        </div>

        <div>
          <FieldLabel field="inflow" />
          <MoneyInput
            aria-label={t("transactions.columns.inflow")}
            currency={currency}
            value={draft.inflow}
            placeholder="0.00"
            onChange={(e) => patch({ inflow: e.target.value, outflow: "" })}
            disabled={locked}
            className={inputClass + " text-end text-success"}
          />
        </div>

        <div>
          <FieldLabel field="outflow" />
          <MoneyInput
            aria-label={t("transactions.columns.outflow")}
            currency={currency}
            value={draft.outflow}
            placeholder="0.00"
            onChange={(e) => patch({ outflow: e.target.value, inflow: "" })}
            disabled={locked}
            className={inputClass + " text-end text-danger"}
          />
        </div>

        <div className="col-span-2 flex justify-end gap-1 md:col-span-1">
          <span className={transaction.flag ? "" : "txn-hover"}>
            <TransactionFlagButton
              transactionId={transaction.id}
              flag={transaction.flag}
            />
          </span>
          {isReconciled ? (
            <button
              type="button"
              onClick={handleUnreconcile}
              disabled={pending}
              title={t("transactions.unreconcile")}
              className="rounded-sm p-1 text-neutral-500 hover:bg-brand-700/10 hover:text-brand-700 disabled:opacity-50"
            >
              <Icon
                name="lock"
                label={t("transactions.unreconcileTransaction")}
                className="text-[1.1em]"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleReconcile}
              disabled={pending}
              title={t("transactions.reconcile")}
              className="txn-hover rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50"
            >
              <Icon
                name="lock_open"
                label={t("transactions.reconcileTransaction")}
                className="text-[1.1em]"
              />
            </button>
          )}
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            disabled={pending}
            title={t("transactions.moreActions")}
            className="txn-hover rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50"
          >
            <Icon
              name="more_vert"
              label={t("transactions.moreActions")}
              className="text-[1.1em]"
            />
          </button>
          {menuOpen &&
            menuPosition &&
            createPortal(
              <div
                ref={menuRef}
                style={{
                  position: "fixed",
                  top: menuPosition.top,
                  left: menuPosition.left,
                }}
                className="z-50 w-40 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-0 py-1 shadow-lg"
              >
                {locked ? (
                  <p className="px-3 py-1.5 text-small text-neutral-600">
                    {t("transactions.deleteFromSplit", { account: transaction.splitCounterpartAccountName ?? "" })}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-start text-small text-danger hover:bg-danger/10"
                  >
                    <Icon name="delete" className="text-[1.1em]" />
                    {t("transactions.delete")}
                  </button>
                )}
              </div>,
              document.body,
            )}
        </div>
      </div>

      {locked && (
        <p className="px-200 pb-2 text-small text-neutral-600">
          {t("transactions.partOfSplit", { account: transaction.splitCounterpartAccountName ?? "" })}
        </p>
      )}

      {splitLines && (linesOpen || isDirty) && (
        <SplitLinesEditor
          lines={splitLines}
          onChange={setSplitLines}
          total={amountFromDraft(draft)}
          categoryGroups={categoryGroups}
          transferAccounts={lineTransferAccounts}
          accountOnBudget={rowOnBudget}
          currency={currency}
        />
      )}

      {/* Cancel/Save get their own strip below the fields while the row is
          dirty, rather than joining reconcile/kebab in the 80px trailing
          column, where four buttons don't fit and spilled left over the
          Outflow input. The strip is right-aligned to the row's edge; on
          mobile it follows the editor's expanded state. */}
      {isDirty && (
        <div
          className={
            (expanded ? "flex " : "hidden ") + "px-200 pb-3 md:flex md:pb-2"
          }
        >
          <div className="flex flex-1 justify-end gap-1">
            <button
              type="button"
              onClick={handleCancel}
              disabled={pending}
              title={t("common.cancel")}
              className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={pending || saveError !== null}
              title={saveError ?? t("common.save")}
              className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {pending ? "…" : t("common.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The blank, already-expanded row opened by "Add Transaction" (#34) - shown
 * at the top of the list while `addingNew`. Reuses TransactionRow's
 * date/payee/category/memo/inflow/outflow fields (same `Draft` shape,
 * `MoneyInput`, payee `datalist`, category `optgroup`s) rather than a
 * separate editor, but there's no committed transaction yet: no
 * mobile-summary toggle, reconcile, or delete - just Cancel (discard),
 * Save (commit + close), and "Save and add another" (commit + stay open on
 * a fresh blank draft) for entering several transactions back-to-back.
 */
function NewTransactionRow({
  accountId,
  accountOnBudget,
  categoryGroups,
  payeeLastCategory,
  transferAccounts,
  createTransaction,
  saveSplitTransaction,
  createScheduledTransaction,
  repeat,
  onRepeatChange,
  listTransferLinkCandidates,
  suggestCardPayment,
  gridCols,
  currency,
  onClose,
}: {
  accountId: string;
  accountOnBudget: boolean;
  categoryGroups: GroupOption[];
  payeeLastCategory: Record<string, string>;
  transferAccounts: TransferAccountOption[];
  createTransaction: (formData: FormData) => Promise<void>;
  saveSplitTransaction?: (formData: FormData) => Promise<void>;
  createScheduledTransaction?: (formData: FormData) => Promise<void>;
  // #243: "" is Never. Any other value, or a date after today, makes Save
  // create a Scheduled Transaction (a future "Never" is a Once schedule).
  // The control lives in the toolbar (RepeatSelect), outside this row.
  repeat: string;
  onRepeatChange: (value: string) => void;
  listTransferLinkCandidates?: (
    formData: FormData,
  ) => Promise<{ id: string; date: string; amount: number; memo: string | null }[]>;
  suggestCardPayment?: SuggestCardPayment;
  gridCols: string;
  currency: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const createAction = useServerAction(createTransaction);
  const splitAction = useServerAction(saveSplitTransaction ?? createTransaction);
  const scheduleAction = useServerAction(
    createScheduledTransaction ?? createTransaction,
  );
  const pending = createAction.pending || splitAction.pending || scheduleAction.pending;
  const error = createAction.error || splitAction.error || scheduleAction.error;
  const [draft, setDraft] = useState<Draft>(blankDraft);
  // #244: the lines while this new transaction is split, else null.
  const [splitLines, setSplitLines] = useState<SplitLineDraft[] | null>(null);

  const [linkCandidates, setLinkCandidates] = useState<
    { id: string; date: string; amount: number; memo: string | null }[]
  >([]);
  const [linkTransactionId, setLinkTransactionId] = useState("");

  function patch(fields: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...fields }));
  }

  function handlePayeeChange(name: string) {
    setDraft((d) => {
      const next = applyPayeeChange(d, name, payeeLastCategory);
      if (transferCategoryMode(name, accountOnBudget, transferAccounts) === "none") {
        return { ...next, categoryId: "" };
      }
      return next;
    });
    setLinkTransactionId("");
    void fillCardPayment(name);
  }

  // ADR 0047: a new payment to or from a card fills in what's set aside for
  // it, as long as no amount has been typed and the payee hasn't changed.
  async function fillCardPayment(name: string) {
    const otherAccountName = parseTransferPayeeName(name);
    if (!suggestCardPayment || !otherAccountName || draft.inflow || draft.outflow) return;
    const form = new FormData();
    form.set("accountId", accountId);
    form.set("otherAccountName", otherAccountName);
    const suggestion = await suggestCardPayment(form).catch(() => null);
    if (!suggestion) return;
    setDraft((d) =>
      d.payeeName === name && !d.inflow && !d.outflow
        ? { ...d, [suggestion.direction]: milliunitsToInput(suggestion.amount) }
        : d,
    );
  }

  const transferOtherName = parseTransferPayeeName(draft.payeeName);
  const categoryMode = transferCategoryMode(
    draft.payeeName,
    accountOnBudget,
    transferAccounts,
  );

  useEffect(() => {
    if (!listTransferLinkCandidates || !transferOtherName) return;
    const amount = draftAmountInput(draft);
    if (!amount || !draft.date) return;
    let cancelled = false;
    const formData = new FormData();
    formData.set("accountId", accountId);
    formData.set("otherAccountName", transferOtherName);
    formData.set("date", draft.date);
    formData.set("amount", String(amount));
    listTransferLinkCandidates(formData).then((rows) => {
      if (!cancelled) setLinkCandidates(rows);
    });
    return () => {
      cancelled = true;
    };
    // draftAmountInput depends on inflow/outflow; list those explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional draft fields
  }, [
    accountId,
    transferOtherName,
    draft.date,
    draft.inflow,
    draft.outflow,
    listTransferLinkCandidates,
  ]);

  function handleCategoryChange(value: string) {
    if (value === SPLIT_CATEGORY_VALUE) setSplitLines((lines) => lines ?? startSplit(draft));
    else setSplitLines(null);
    patch({ categoryId: value });
  }

  function fieldsFromDraft(withLink = true) {
    return {
      accountId,
      date: draft.date,
      payeeName: draft.payeeName,
      categoryId: draft.categoryId,
      memo: draft.memo,
      amount: String(draftAmountInput(draft)),
      ...(withLink && linkTransactionId ? { linkTransactionId } : {}),
    };
  }

  // Whether Save creates a Scheduled Transaction rather than a transaction.
  const scheduling =
    !!createScheduledTransaction && (repeat !== "" || draft.date > todayISODate());

  // #244: a split saves as one transaction; scheduled splits aren't
  // supported, so a row that would be scheduled can't be split.
  const canSplit = Boolean(saveSplitTransaction) && !transferOtherName && !scheduling;
  const splitError = splitSaveError(splitLines, amountFromDraft(draft));
  const saveError =
    splitLines && scheduling
      ? t("transactions.scheduledNoSplit")
      : splitError && t(`errors.${splitError.key}`, splitError.values);

  function run(): Promise<unknown> {
    if (splitLines) {
      return splitAction.run({
        accountId,
        date: draft.date,
        payeeName: draft.payeeName,
        memo: draft.memo,
        amount: String(draftAmountInput(draft)),
        lines: splitLinesFormValue(splitLines),
      });
    }
    if (!scheduling) return createAction.run(fieldsFromDraft());
    // A schedule can't link an existing row: its Transfer pairs are
    // created fresh each time an occurrence is entered.
    return scheduleAction.run({ ...fieldsFromDraft(false), frequency: repeat || "ONCE" });
  }

  async function handleSave() {
    try {
      await run();
      onClose();
    } catch {
      // error is surfaced via `error` below
    }
  }

  async function handleSaveAndAddAnother() {
    try {
      await run();
      setDraft(blankDraft());
      setSplitLines(null);
      onRepeatChange("");
      setLinkCandidates([]);
      setLinkTransactionId("");
    } catch {
      // error is surfaced via `error` below
    }
  }

  return (
    <div className="border-b border-neutral-100 bg-brand-700/5 text-body">
      {error && (
        <p className="bg-danger/10 px-200 py-1 text-small text-danger">
          {error}
        </p>
      )}
      <div
        className={`grid grid-cols-2 gap-x-3 gap-y-2 px-200 py-3 md:grid md:items-center md:gap-2 md:py-1 ${gridCols}`}
      >
        {/* Desktop-only placeholder for the bulk-select checkbox column
            (#41) - a blank, uncommitted row can't be selected, but still
            needs to occupy that column so the fields below line up with
            the rest of the table. */}
        <div className="hidden md:block" />

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="date" />
          <input
            aria-label={t("transactions.columns.date")}
            type="date"
            value={draft.date}
            onChange={(e) => patch({ date: e.target.value })}
            className={inputClass}
          />
        </div>

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="payee" />
          <input
            aria-label={t("transactions.columns.payee")}
            type="text"
            value={draft.payeeName}
            list="payee-suggestions"
            dir="auto"
            placeholder={t("transactions.columns.payee")}
            onChange={(e) => handlePayeeChange(e.target.value)}
            className={inputClass}
          />
        </div>

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="category" />
          <CategoryOptions
            ariaLabel={t("transactions.columns.category")}
            groups={categoryGroups}
            value={draft.categoryId}
            onChange={handleCategoryChange}
            splitOption={
              canSplit
                ? splitLines
                  ? t("transactions.splitCount", { count: splitLines.length })
                  : t("transactions.split")
                : undefined
            }
            disabled={categoryMode === "none"}
            disabledTitle={
              categoryMode === "none"
                ? t("transactions.transferNoCategory")
                : undefined
            }
            className={inputClass}
          />
        </div>

        <div className="col-span-2 md:col-span-1">
          <FieldLabel field="memo" />
          <input
            aria-label={t("transactions.columns.memo")}
            type="text"
            value={draft.memo}
            dir="auto"
            placeholder={t("transactions.columns.memo")}
            onChange={(e) => patch({ memo: e.target.value })}
            className={inputClass}
          />
        </div>

        <div>
          <FieldLabel field="inflow" />
          <MoneyInput
            aria-label={t("transactions.columns.inflow")}
            currency={currency}
            value={draft.inflow}
            placeholder="0.00"
            onChange={(e) => patch({ inflow: e.target.value, outflow: "" })}
            className={inputClass + " text-end text-success"}
          />
        </div>

        <div>
          <FieldLabel field="outflow" />
          <MoneyInput
            aria-label={t("transactions.columns.outflow")}
            currency={currency}
            value={draft.outflow}
            placeholder="0.00"
            onChange={(e) => patch({ outflow: e.target.value, inflow: "" })}
            className={inputClass + " text-end text-danger"}
          />
        </div>
      </div>

      {splitLines && (
        <SplitLinesEditor
          lines={splitLines}
          onChange={setSplitLines}
          total={amountFromDraft(draft)}
          categoryGroups={categoryGroups}
          transferAccounts={transferAccounts.filter((a) => a.id !== accountId)}
          accountOnBudget={accountOnBudget}
          currency={currency}
        />
      )}

      {/* #138: offer to link a matching unlinked row in the other account. */}
      {!scheduling && transferOtherName && linkCandidates.length > 0 && (
        <div className="border-t border-neutral-100 px-200 py-2 text-small text-neutral-700">
          <label className="flex flex-wrap items-center gap-2">
            <span>{t("transactions.linkExisting", { account: transferOtherName })}</span>
            <select
              value={linkTransactionId}
              onChange={(e) => setLinkTransactionId(e.target.value)}
              className="rounded-sm border border-neutral-200 bg-neutral-0 px-2 py-1"
            >
              <option value="">{t("transactions.createTransferRow")}</option>
              {linkCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.date}
                  {c.memo ? ` · ${c.memo}` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Actions get their own row below the input fields rather than
          squeezing into the table's narrow trailing column - unlike
          TransactionRow's icon-only actions, "Save and add another" needs
          the room. On desktop this row reuses gridCols and spans every
          field column but the last (`col-[1/-2]`) so the button
          group's right edge lines up with Outflow's above it, instead of
          drifting into the trailing column TransactionRow reserves for its
          icon actions - which this row leaves empty. */}
      <div
        className={`flex border-t border-neutral-100 px-200 pb-3 pt-2 md:grid md:items-center md:gap-2 md:pb-2 md:pt-1 ${gridCols}`}
      >
        <div className="flex flex-1 flex-wrap items-center justify-end gap-1 md:flex-none md:col-[1/-2]">
          {scheduling && (
            <span className="me-auto flex items-center gap-1 text-small text-neutral-600">
              <Icon name="event_repeat" className="text-[1.1em]" />
              {t("transactions.savesAsScheduled")}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            title={t("common.cancel")}
            className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={handleSaveAndAddAnother}
            disabled={pending || saveError !== null}
            title={saveError ?? t("transactions.saveAndAddAnother")}
            className="rounded-sm border border-brand-700 px-2 py-1 text-small font-medium text-brand-700 hover:bg-brand-700/10 disabled:opacity-50"
          >
            {pending ? "…" : t("transactions.saveAndAddAnother")}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={pending || saveError !== null}
            title={saveError ?? t("common.save")}
            className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? "…" : t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A register field's name, shown above its input on phones only. */
function FieldLabel({
  field,
}: {
  field: "date" | "payee" | "category" | "memo" | "inflow" | "outflow";
}) {
  const t = useTranslations("transactions.columns");
  return <label className="mb-1 block text-small text-neutral-600 md:hidden">{t(field)}</label>;
}
