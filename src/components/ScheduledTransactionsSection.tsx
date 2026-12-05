"use client";

import { useState } from "react";
import type { ScheduleFrequency } from "@prisma/client";
import { formatMilliunits, milliunitsToNumber } from "@/lib/money";
import { draftAmountInput, type Draft } from "@/lib/transactionDraft";
import { frequencyLabel, SCHEDULE_FREQUENCIES } from "@/lib/scheduleOccurrences";
import type { ScheduledRow } from "@/lib/scheduledView";
import { parseTransferPayeeName } from "@/lib/transfers";
import { CategoryOptions } from "@/components/CategoryOptions";
import { MoneyInput } from "@/components/MoneyInput";
import { Icon } from "@/components/Icon";
import { PayeeSuggestions } from "@/components/PayeeSuggestions";
import { useServerAction } from "@/components/useServerAction";

type CategoryOption = { id: string; name: string };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };
type TransferAccountOption = { id: string; name: string; onBudget: boolean };
type Action = (formData: FormData) => Promise<void>;

export type ScheduleActions = {
  updateScheduledTransaction: Action;
  skipScheduledTransaction: Action;
  enterScheduledTransactionNow: Action;
  deleteScheduledTransaction: Action;
};

const inputClass =
  "w-full rounded-sm border border-neutral-200 bg-neutral-0 px-1 py-0.5 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";
const iconButton =
  "flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-small text-neutral-700 hover:bg-neutral-100 disabled:opacity-50";

function categoryName(groups: GroupOption[], categoryId: string): string {
  for (const group of groups) {
    const match = group.categories.find((c) => c.id === categoryId);
    if (match) return match.name;
  }
  return "";
}

/** A Transfer with no category shows nothing; anything else shows
 * Uncategorized. */
function categoryLabel(groups: GroupOption[], row: ScheduledRow): string {
  const name = categoryName(groups, row.categoryId);
  if (name) return name;
  return parseTransferPayeeName(row.payeeName) ? "" : "Uncategorized";
}

const ONCE_SKIP_CONFIRM = "Skip this scheduled transaction? It only happens once, so it will be deleted.";
const DELETE_CONFIRM = "Delete this scheduled transaction? Transactions already entered from it stay.";

function formatDate(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The Scheduled section above a register (#243 / ADR 0015). Scheduled
 * rows aren't transactions: they move no balance until entered, and the
 * list's filters and bulk selection don't apply to them. Renders nothing
 * when there are none.
 */
export function ScheduledTransactionsSection({
  rows,
  categoryGroups,
  payeeNames,
  transferAccounts,
  accountId,
  showAccount = false,
  currency,
  actions,
}: {
  rows: ScheduledRow[];
  categoryGroups: GroupOption[];
  payeeNames: string[];
  transferAccounts: TransferAccountOption[];
  /** The register's account, so a schedule can't transfer to itself. */
  accountId?: string;
  showAccount?: boolean;
  currency: string;
  actions: ScheduleActions;
}) {
  if (rows.length === 0) return null;

  return (
    <details
      open
      className="overflow-hidden rounded-lg border border-neutral-200 bg-neutral-0"
      aria-label="Scheduled transactions"
    >
      <summary className="flex cursor-pointer items-center gap-1 bg-neutral-100 px-200 py-2 text-small font-medium uppercase tracking-wide text-neutral-600">
        <Icon name="event_repeat" className="text-[1.1em]" />
        Scheduled ({rows.length})
      </summary>
      <PayeeSuggestions
        id="scheduled-payee-suggestions"
        payeeNames={payeeNames}
        transferAccounts={transferAccounts}
        excludeAccountId={accountId}
      />
      <ul className="divide-y divide-neutral-100">
        {rows.map((row) => (
          <ScheduledRowItem
            key={row.id}
            row={row}
            categoryGroups={categoryGroups}
            showAccount={showAccount}
            currency={currency}
            actions={actions}
          />
        ))}
      </ul>
    </details>
  );
}

/**
 * Enter now / Skip / Delete for one schedule, with one pending flag and
 * one error between them. Skipping a Once schedule and deleting both ask
 * first.
 */
function useScheduleRowActions(row: ScheduledRow, actions: ScheduleActions) {
  const enterNow = useServerAction(actions.enterScheduledTransactionNow);
  const skip = useServerAction(actions.skipScheduledTransaction);
  const remove = useServerAction(actions.deleteScheduledTransaction);
  const all = [enterNow, skip, remove];

  async function run(action: typeof enterNow, confirmMessage?: string) {
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    try {
      await action.run({ scheduleId: row.id });
    } catch {
      // surfaced via `error`
    }
  }

  return {
    pending: all.some((a) => a.pending),
    error: all.find((a) => a.error)?.error ?? null,
    onEnterNow: () => run(enterNow),
    onSkip: () => run(skip, row.frequency === "ONCE" ? ONCE_SKIP_CONFIRM : undefined),
    onDelete: () => run(remove, DELETE_CONFIRM),
  };
}

function ScheduledRowItem({
  row,
  categoryGroups,
  showAccount,
  currency,
  actions,
}: {
  row: ScheduledRow;
  categoryGroups: GroupOption[];
  showAccount: boolean;
  currency: string;
  actions: ScheduleActions;
}) {
  const [editing, setEditing] = useState(false);
  const { error, ...rowActions } = useScheduleRowActions(row, actions);

  if (editing) {
    return (
      <ScheduleEditor
        row={row}
        categoryGroups={categoryGroups}
        currency={currency}
        update={actions.updateScheduledTransaction}
        onClose={() => setEditing(false)}
      />
    );
  }

  return (
    <li className="px-200 py-2 text-body text-neutral-600" data-testid="scheduled-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ScheduledRowSummary row={row} categoryGroups={categoryGroups} showAccount={showAccount} currency={currency} />
        <ScheduledRowActions row={row} {...rowActions} onEdit={() => setEditing(true)} />
      </div>
      {error && <p className="mt-1 text-small text-danger">{error}</p>}
    </li>
  );
}

function ScheduledRowSummary({
  row,
  categoryGroups,
  showAccount,
  currency,
}: {
  row: ScheduledRow;
  categoryGroups: GroupOption[];
  showAccount: boolean;
  currency: string;
}) {
  return (
    <>
      <span className="w-28 shrink-0 font-medium text-neutral-800">{formatDate(row.nextDate)}</span>
      {showAccount && <span className="w-28 shrink-0 truncate">{row.accountName}</span>}
      <span className="min-w-0 flex-1 truncate text-neutral-800">{row.payeeName || "—"}</span>
      <span className="min-w-0 flex-1 truncate">{categoryLabel(categoryGroups, row)}</span>
      <span className="min-w-0 flex-1 truncate">{row.memo}</span>
      <span className="flex items-center gap-0.5 text-small">
        <Icon name="repeat" className="text-[1em]" />
        {frequencyLabel(row.frequency)}
      </span>
      <span className={"w-24 text-right font-medium " + (row.amount < 0 ? "text-danger" : "text-success")}>
        {formatMilliunits(row.amount, currency)}
      </span>
    </>
  );
}

function ScheduledRowActions({
  row,
  pending,
  onEnterNow,
  onSkip,
  onEdit,
  onDelete,
}: {
  row: ScheduledRow;
  pending: boolean;
  onEnterNow: () => void;
  onSkip: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <button type="button" className={iconButton} disabled={pending} onClick={onEnterNow}>
        <Icon name="check" className="text-[1.1em]" /> Enter now
      </button>
      <button type="button" className={iconButton} disabled={pending} onClick={onSkip}>
        <Icon name="skip_next" className="text-[1.1em]" /> Skip
      </button>
      <button
        type="button"
        className={iconButton}
        disabled={pending || row.mirrored}
        title={row.mirrored ? `Edit it from ${row.ownerAccountName}` : undefined}
        onClick={onEdit}
      >
        <Icon name="edit" className="text-[1.1em]" /> Edit
      </button>
      <button
        type="button"
        className={iconButton}
        disabled={pending}
        aria-label="Delete scheduled transaction"
        onClick={onDelete}
      >
        <Icon name="delete" className="text-[1.1em]" />
      </button>
    </div>
  );
}

type ScheduleDraft = Draft & { frequency: ScheduleFrequency };

function draftFromRow(row: ScheduledRow): ScheduleDraft {
  return {
    date: row.nextDate,
    frequency: row.frequency,
    payeeName: row.payeeName,
    categoryId: row.categoryId,
    memo: row.memo,
    inflow: row.amount > 0 ? String(milliunitsToNumber(row.amount)) : "",
    outflow: row.amount < 0 ? String(milliunitsToNumber(-row.amount)) : "",
  };
}

/** Edits the schedule itself: every future occurrence changes, entered
 * transactions don't. */
function ScheduleEditor({
  row,
  categoryGroups,
  currency,
  update,
  onClose,
}: {
  row: ScheduledRow;
  categoryGroups: GroupOption[];
  currency: string;
  update: Action;
  onClose: () => void;
}) {
  const { run, pending, error } = useServerAction(update);
  const [draft, setDraft] = useState<ScheduleDraft>(() => draftFromRow(row));
  const patch = (fields: Partial<ScheduleDraft>) => setDraft((d) => ({ ...d, ...fields }));

  async function handleSave() {
    try {
      await run({
        scheduleId: row.id,
        date: draft.date,
        frequency: draft.frequency,
        payeeName: draft.payeeName,
        categoryId: draft.categoryId,
        memo: draft.memo,
        amount: String(draftAmountInput(draft)),
      });
      onClose();
    } catch {
      // surfaced via `error`
    }
  }

  return (
    <li className="bg-brand-700/5 px-200 py-2 text-body" data-testid="scheduled-row-editor">
      {error && <p className="mb-1 text-small text-danger">{error}</p>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-[130px_150px_1fr_1fr_1fr_100px_100px]">
        <input aria-label="Next date" type="date" value={draft.date} onChange={(e) => patch({ date: e.target.value })} className={inputClass} />
        <select
          aria-label="Repeat"
          value={draft.frequency}
          onChange={(e) => patch({ frequency: e.target.value as ScheduleFrequency })}
          className={inputClass}
        >
          {SCHEDULE_FREQUENCIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <input
          aria-label="Payee"
          type="text"
          list="scheduled-payee-suggestions"
          value={draft.payeeName}
          onChange={(e) => patch({ payeeName: e.target.value })}
          className={inputClass}
        />
        <CategoryOptions
          groups={categoryGroups}
          value={draft.categoryId}
          onChange={(value) => patch({ categoryId: value })}
          className={inputClass}
        />
        <input aria-label="Memo" type="text" value={draft.memo} onChange={(e) => patch({ memo: e.target.value })} className={inputClass} />
        <MoneyInput
          aria-label="Inflow"
          currency={currency}
          value={draft.inflow}
          placeholder="Inflow"
          onChange={(e) => patch({ inflow: e.target.value, outflow: "" })}
          className={inputClass + " text-right text-success"}
        />
        <MoneyInput
          aria-label="Outflow"
          currency={currency}
          value={draft.outflow}
          placeholder="Outflow"
          onChange={(e) => patch({ outflow: e.target.value, inflow: "" })}
          className={inputClass + " text-right text-danger"}
        />
      </div>
      <div className="mt-2 flex justify-end gap-1">
        <button type="button" onClick={onClose} disabled={pending} className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50">
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={pending}
          className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {pending ? "…" : "Save"}
        </button>
      </div>
    </li>
  );
}
