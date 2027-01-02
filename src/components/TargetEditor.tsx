"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { addMonths, formatBudgetMonth, monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import { formatMilliunitsLtr, numberToMilliunits } from "@/lib/money";
import {
  describeTarget,
  dueLabel,
  historyRanges,
  labelOf,
  nextChangeAfter,
  targetAsOf,
  targetProgress,
  weekdayNames,
  type TargetHistoryEntry,
  type TargetRowNumbers,
  type TargetText,
} from "@/lib/targetDisplay";
import {
  behaviorChoices,
  behaviorLabel,
  draftFrom,
  EDITOR_CADENCES,
  LAST_DAY,
  paymentEditorKinds,
  targetFields,
  withCadence,
  withRepeat,
  type EditorKind,
  type RepeatUnit,
  type TargetDraft,
} from "@/lib/targetForm";
import type { TargetCadence } from "@/lib/targets";
import { Icon } from "@/components/Icon";
import { MoneyInput } from "@/components/MoneyInput";
import { useServerAction } from "@/components/useServerAction";
import { useTargetText } from "@/components/useTargetText";

type Action = (formData: FormData) => Promise<void>;
type Fmt = (milliunits: number) => string;

/** The four target actions (#170), handed down from the budget page. */
export type TargetActions = {
  setTarget: Action;
  removeTarget: Action;
  snoozeTarget: Action;
  unsnoozeTarget: Action;
};

const fieldClass =
  "w-full rounded-sm border border-neutral-200 bg-neutral-0 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";
const labelClass = "mb-0.5 block text-small text-neutral-600";

/**
 * A category's target editor (#171), expanded in place under its budget
 * row: the kind, amount and schedule, a note on which months the change
 * applies to (ADR 0011's effective-from rows), Snooze/Remove, and the
 * target's history and this month's numbers beside the form.
 */
export function TargetEditor({
  categoryId,
  payment,
  loanPayment,
  row,
  history,
  snoozed,
  month: monthKey,
  currency,
  actions,
  onDone,
}: {
  categoryId: string;
  /** A Payment Category, which gets YNAB's card targets (ADR 0043). */
  payment?: boolean;
  /** A loan's paired category, whose target is its debt payment (ADR 0052). */
  loanPayment?: boolean;
  row: TargetRowNumbers;
  history: TargetHistoryEntry[];
  snoozed: boolean;
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  currency: string;
  actions: TargetActions;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(() => draftFrom(row.target, payment || loanPayment));
  const { save, remove, snooze, pending, error } = useTargetActions(actions, snoozed);

  const month = parseBudgetMonth(monthKey) ?? new Date();
  const fmt: Fmt = (milliunits) => formatMilliunitsLtr(milliunits, currency);
  const text = useTargetText();
  const t = useTranslations("budget.targetEditor");

  async function run(action: typeof save, fields: Record<string, string | undefined> = {}) {
    try {
      await action.run({ categoryId, month: monthKey, ...fields });
      onDone();
    } catch {
      // error is surfaced via the action's error
    }
  }

  return (
    <div className="grid gap-200 border-b border-neutral-100 bg-neutral-100 px-200 py-200 md:grid-cols-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(save, targetFields(draft));
        }}
        className="space-y-2 text-body"
        aria-label={t("formLabel")}
      >
        <KindPicker payment={payment} loanPayment={loanPayment} draft={draft} onChange={setDraft} />
        <ScheduleFields draft={draft} currency={currency} onChange={setDraft} intlLocale={text.intlLocale} />
        <EffectiveFromNote history={history} month={month} fmt={fmt} text={text} />
        {error && <p className="rounded-sm bg-danger/10 px-2 py-1 text-small text-danger">{error}</p>}
        <EditorButtons
          hasTarget={row.target !== null}
          snoozed={snoozed}
          month={month}
          pending={pending}
          onSnooze={() => void run(snooze)}
          onRemove={() => void run(remove)}
          onCancel={onDone}
        />
      </form>

      <TargetHistory history={history} row={row} month={month} fmt={fmt} text={text} />
    </div>
  );
}

/** The editor's three server actions, and whether any is running or failed. */
function useTargetActions(actions: TargetActions, snoozed: boolean) {
  const save = useServerAction(actions.setTarget);
  const remove = useServerAction(actions.removeTarget);
  const snooze = useServerAction(snoozed ? actions.unsnoozeTarget : actions.snoozeTarget);
  const pending = save.pending || remove.pending || snooze.pending;
  const error = save.error || remove.error || snooze.error;
  return { save, remove, snooze, pending, error };
}

/** Save, Snooze/Unsnooze, Cancel and Remove. Snooze and Remove only
 * show once there's a target. */
function EditorButtons({
  hasTarget,
  snoozed,
  month,
  pending,
  onSnooze,
  onRemove,
  onCancel,
}: {
  hasTarget: boolean;
  snoozed: boolean;
  month: Date;
  pending: boolean;
  onSnooze: () => void;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("budget.targetEditor");
  const tCommon = useTranslations("common");
  const { intlLocale } = useTargetText();
  const monthName = month.toLocaleString(intlLocale, { month: "long", timeZone: "UTC" });
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <button
        type="submit"
        disabled={pending}
        className="rounded-sm bg-brand-700 px-3 py-1 text-body font-medium text-neutral-0 hover:bg-brand-800 disabled:opacity-50"
      >
        {t("save")}
      </button>
      {hasTarget && (
        <button
          type="button"
          disabled={pending}
          onClick={onSnooze}
          className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-body text-target-snoozed-fg hover:bg-target-snoozed-bg disabled:opacity-50"
        >
          <Icon name="snooze" />
          {snoozed ? t("unsnooze") : t("snoozeFor", { month: monthName })}
        </button>
      )}
      <button type="button" onClick={onCancel} className="rounded-sm px-2 py-1 text-body text-neutral-600 hover:bg-neutral-200">
        {tCommon("cancel")}
      </button>
      {hasTarget && (
        <button
          type="button"
          disabled={pending}
          onClick={onRemove}
          className="ms-auto inline-flex items-center gap-1 rounded-sm px-2 py-1 text-body text-danger hover:bg-danger/10 disabled:opacity-50"
        >
          <Icon name="delete" /> {t("remove")}
        </button>
      )}
    </div>
  );
}

type DraftProps = { draft: TargetDraft; onChange: (update: (draft: TargetDraft) => TargetDraft) => void };

const segmentClass = (selected: boolean) =>
  "flex-1 rounded-sm px-2 py-1 text-small " +
  (selected ? "bg-neutral-0 font-semibold text-brand-700 shadow-sm" : "text-neutral-600 hover:text-neutral-900");

/** The top of the editor: YNAB's Weekly / Monthly / Yearly / Custom tabs
 * (ADR 0049), or a Payment Category's two card targets (ADR 0043). */
function KindPicker({
  payment,
  loanPayment,
  draft,
  onChange,
}: DraftProps & { payment?: boolean; loanPayment?: boolean }) {
  const t = useTranslations("budget.targetEditor");
  // A loan's paired category takes one target: YNAB's monthly debt
  // payment (ADR 0052), stored as a monthly Set aside.
  if (loanPayment) {
    return (
      <div role="group" aria-label={t("kindLabel")} className="flex gap-1 rounded-sm bg-neutral-200 p-0.5">
        <button type="button" aria-pressed className={segmentClass(true)}>
          {t("kinds.DEBT_PAYMENT")}
        </button>
      </div>
    );
  }
  if (payment) {
    return (
      <div role="group" aria-label={t("kindLabel")} className="flex gap-1 rounded-sm bg-neutral-200 p-0.5">
        {paymentEditorKinds().map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={draft.kind === kind}
            onClick={() => onChange((d) => ({ ...d, kind }))}
            className={segmentClass(draft.kind === kind)}
          >
            {t(`kinds.${kind as "PAY_MONTHLY" | "PAY_OFF"}`)}
          </button>
        ))}
      </div>
    );
  }
  const tabLabel = (cadence: TargetCadence) =>
    cadence === "WEEKLY" ? t("weekly") : cadence === "MONTHLY" ? t("monthly") : cadence === "YEARLY" ? t("yearly") : t("custom");
  return (
    <div role="group" aria-label={t("cadenceLabel")} className="flex gap-1 rounded-sm bg-neutral-200 p-0.5">
      {EDITOR_CADENCES.map((cadence) => (
        <button
          key={cadence}
          type="button"
          aria-pressed={draft.cadence === cadence}
          onClick={() => onChange((d) => withCadence(d, cadence))}
          className={segmentClass(draft.cadence === cadence)}
        >
          {tabLabel(cadence)}
        </button>
      ))}
    </div>
  );
}

/** Amount, the date field the tab uses, a custom target's repeat, and what
 * to do next time. */
function ScheduleFields({ draft, currency, onChange, intlLocale }: DraftProps & { currency: string; intlLocale: string }) {
  const t = useTranslations("budget.targetEditor");
  const set = (patch: Partial<TargetDraft>) => onChange((d) => ({ ...d, ...patch }));
  // Pay off balance by date takes its amount from what the card owes (ADR 0043).
  const payOff = draft.kind === "PAY_OFF";
  const card = payOff || draft.kind === "PAY_MONTHLY";
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
        {!payOff && (
          <label className="block">
            <span className={labelClass}>{t("amount")}</span>
            <MoneyInput
              currency={currency}
              min="0.01"
              required
              value={draft.amount}
              onChange={(e) => set({ amount: e.target.value })}
              className={fieldClass}
            />
          </label>
        )}
        {payOff ? (
          <label className="block">
            <span className={labelClass}>{t("payOffBy")}</span>
            <input type="month" required value={draft.dueMonth} onChange={(e) => set({ dueMonth: e.target.value })} className={fieldClass} />
          </label>
        ) : (
          <CadenceField draft={draft} set={set} intlLocale={intlLocale} />
        )}
      </div>
      {!card && draft.cadence === "CUSTOM" && <RepeatField draft={draft} onChange={onChange} />}
      {!card && <BehaviorField draft={draft} currency={currency} set={set} />}
    </div>
  );
}

/** Weekday, due day or due date, by tab. */
function CadenceField({
  draft,
  set,
  intlLocale,
}: {
  draft: TargetDraft;
  set: (patch: Partial<TargetDraft>) => void;
  intlLocale: string;
}) {
  const t = useTranslations("budget.targetEditor");
  // A Payment Category's monthly payment keeps a monthly due day.
  const cadence = draft.kind === "PAY_MONTHLY" ? "MONTHLY" : draft.cadence;
  switch (cadence) {
    case "WEEKLY":
      return (
        <label className="block">
          <span className={labelClass}>{t("every")}</span>
          <select value={draft.weekday} onChange={(e) => set({ weekday: e.target.value })} className={fieldClass}>
            {weekdayNames(intlLocale).map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        </label>
      );
    case "YEARLY":
      return (
        <label className="block">
          <span className={labelClass}>{t("by")}</span>
          <input type="date" required value={draft.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className={fieldClass} />
        </label>
      );
    case "CUSTOM": {
      // Have a balance of may go without a date, as in YNAB.
      const optional = draft.kind === "BALANCE";
      return (
        <label className="block">
          <span className={labelClass}>{optional ? t("dueOnOptional") : t("dueOn")}</span>
          <input
            type="date"
            required={!optional}
            value={draft.dueDate}
            onChange={(e) => set({ dueDate: e.target.value })}
            className={fieldClass}
          />
        </label>
      );
    }
    default:
      return (
        <label className="block">
          <span className={labelClass}>{t("by")}</span>
          <select value={draft.dueDay || LAST_DAY} onChange={(e) => set({ dueDay: e.target.value })} className={fieldClass}>
            {Array.from({ length: 30 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
            <option value={LAST_DAY}>{t("lastDay")}</option>
          </select>
        </label>
      );
  }
}

/** A custom target's Repeat switch and "every N months or years". */
function RepeatField({ draft, onChange }: DraftProps) {
  const t = useTranslations("budget.targetEditor");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="inline-flex items-center gap-1.5 py-1 text-body">
        <input
          type="checkbox"
          checked={draft.repeat}
          onChange={(e) => onChange((d) => withRepeat(d, e.target.checked))}
          className="accent-brand-700"
        />
        {t("repeat")}
      </label>
      {draft.repeat && (
        <>
          <label className="block w-20">
            <span className={labelClass}>{t("repeatEvery")}</span>
            <input
              type="number"
              min={1}
              max={12}
              required
              inputMode="numeric"
              value={draft.repeatEvery}
              onChange={(e) => onChange((d) => ({ ...d, repeatEvery: e.target.value }))}
              className={fieldClass}
            />
          </label>
          <label className="block w-28">
            <span className="sr-only">{t("repeatEvery")}</span>
            <select
              value={draft.repeatUnit}
              onChange={(e) => onChange((d) => ({ ...d, repeatUnit: e.target.value as RepeatUnit }))}
              className={fieldClass}
            >
              <option value="MONTHS">{t("repeatUnits.MONTHS")}</option>
              <option value="YEARS">{t("repeatUnits.YEARS")}</option>
            </select>
          </label>
        </>
      )}
    </div>
  );
}

/** "Next month I want to: Set aside another ₪410.00 / Refill up to …". */
function BehaviorField({
  draft,
  currency,
  set,
}: {
  draft: TargetDraft;
  currency: string;
  set: (patch: Partial<TargetDraft>) => void;
}) {
  const t = useTranslations("budget.targetEditor");
  const parsed = Number(draft.amount);
  const amount = formatMilliunitsLtr(Number.isFinite(parsed) ? numberToMilliunits(parsed) : 0, currency);
  return (
    <label className="block">
      <span className={labelClass}>{t(`behaviorLabel.${behaviorLabel(draft)}`)}</span>
      <select value={draft.kind} onChange={(e) => set({ kind: e.target.value as EditorKind })} className={fieldClass}>
        {behaviorChoices(draft).map((choice) => (
          <option key={choice.kind} value={choice.kind}>
            {t(`behaviors.${choice.message}`, { amount })}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "Applies from October 2026 onwards. September 2026 and earlier keep: …" */
function EffectiveFromNote({
  history,
  month,
  fmt,
  text,
}: {
  history: TargetHistoryEntry[];
  month: Date;
  fmt: Fmt;
  text: TargetText;
}) {
  const t = useTranslations("budget.targetEditor");
  const label = (date: Date) => monthLabel(date, "long", text.intlLocale);
  const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>;
  const previous = addMonths(month, -1);
  const earlier = targetAsOf(history, formatBudgetMonth(previous));
  const replacesThisMonth = history.some((entry) => entry.startMonth === formatBudgetMonth(month));
  const later = nextChangeAfter(history, formatBudgetMonth(month));
  return (
    <div className="flex gap-2 rounded-sm border-s-4 border-brand-700 bg-neutral-0 px-2 py-1.5 text-small text-neutral-600">
      <Icon name="event_upcoming" />
      <div>
        <div className="text-neutral-800">
          {later
            ? t.rich("appliesUntil", {
                from: label(month),
                until: label(addMonths(parseBudgetMonth(later.startMonth) ?? month, -1)),
                strong,
              })
            : t.rich("appliesOnwards", { from: label(month), strong })}
        </div>
        <div>
          <bdi>
            {earlier
              ? t("earlierKeep", { month: label(previous), target: describeTarget(earlier, fmt, text) })
              : t("earlierNone", { month: label(previous) })}
          </bdi>
          {replacesThisMonth && ` ${t("replacesThisMonth")}`}
          {later && ` ${t("laterKeeps", { month: labelOf(later.startMonth, text.intlLocale) })}`}
        </div>
      </div>
    </div>
  );
}

function TargetHistory({
  history,
  row,
  month,
  fmt,
  text,
}: {
  history: TargetHistoryEntry[];
  row: TargetRowNumbers;
  month: Date;
  fmt: Fmt;
  text: TargetText;
}) {
  const t = useTranslations("budget.targetEditor");
  return (
    <div className="space-y-2 text-small text-neutral-600">
      <h3 className="font-semibold text-neutral-800">{t("history")}</h3>
      {history.length === 0 ? (
        <p>{t("neverHad")}</p>
      ) : (
        <ol className="space-y-1">
          {historyRanges(history, text).map((entry) => (
            <li key={entry.startMonth}>
              <strong className="text-neutral-800">{t("rangeLabel", { range: entry.range })}</strong>{" "}
              <bdi>{describeTarget(entry.target, fmt, text)}</bdi>
            </li>
          ))}
        </ol>
      )}
      <ThisMonth row={row} month={month} fmt={fmt} text={text} />
    </div>
  );
}

/** This month's numbers: needed, funded so far, due, whole target. */
function ThisMonth({ row, month, fmt, text }: { row: TargetRowNumbers; month: Date; fmt: Fmt; text: TargetText }) {
  const t = useTranslations("budget.targetEditor");
  if (!row.target || !row.need) return null;
  const progress = targetProgress(row, month);
  const lines: [string, string][] = [
    [t("needed"), fmt(row.need.needed)],
    ...(progress && progress.of > 0
      ? [[t("fundedSoFar"), text.t("haveOf", { have: fmt(progress.have), of: fmt(progress.of) })] as [string, string]]
      : []),
    [t("due"), dueLabel(row.target, month, text)],
    ...(row.need.goal
      ? [[t("wholeTarget"), text.t("haveOf", { have: fmt(row.need.goal.have), of: fmt(row.need.goal.amount) })] as [string, string]]
      : []),
  ];
  return (
    <div className="pt-1">
      <h3 className="font-semibold text-neutral-800">{t("thisMonth")}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2">
        {lines.map(([term, value]) => (
          <div key={term} className="contents">
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
