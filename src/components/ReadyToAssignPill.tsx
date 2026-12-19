"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type Ref } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { MoneyInput } from "@/components/MoneyInput";
import { AvailableOptions } from "@/components/AvailableOptions";
import { AutoAssignMenu, AutoAssignToasts, type AutoAssignDone } from "@/components/AutoAssignMenu";
import { MoveMoneyPopover } from "@/components/MoveMoneyPopover";
import { activityTransactionsHref } from "@/components/ActivityLink";
import { useAutoAssign } from "@/components/ReadyToAssignContext";
import { formatMilliunits, milliunitsToNumber, numberToMilliunits } from "@/lib/money";
import {
  READY_TO_ASSIGN,
  type NextMonthWarning,
  type ReadyToAssignBreakdown,
  type ReadyToAssignState,
} from "@/lib/readyToAssign";
import { UNCATEGORIZED } from "@/lib/transactionFilters";
import type { MonthSummary } from "@/lib/monthSummary";

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/**
 * Each Ready to Assign state's icon and colours (#136, variant B); its
 * label and hint are in the messages under budget.readyToAssign.states.
 * Every state has an icon and a label, so colour is never the only
 * signal. The green and red reuse the Funded and Overspent tokens, which
 * are the same fills #136 settled on. Class names are spelled out in full
 * so Tailwind finds them.
 */
export const READY_TO_ASSIGN_STYLE: Record<ReadyToAssignState, { icon: string; fill: string }> = {
  positive: { icon: "savings", fill: "bg-target-funded-bg text-target-funded-fg" },
  zero: { icon: "check_circle", fill: "bg-neutral-100 text-neutral-800 ring-1 ring-inset ring-neutral-200" },
  negative: { icon: "error", fill: "bg-target-overspent-bg text-target-overspent-fg" },
};

type StateStyle = { icon: string; fill: string };

/** An amount that never reorders next to right-to-left text. */
function Amount({ milliunits, currency }: { milliunits: number; currency: string }) {
  return <bdi dir="ltr">{formatMilliunits(milliunits, currency)}</bdi>;
}

/** The rich-text tag the messages wrap amounts in: `<ltr>{amount}</ltr>`. */
const ltr = (chunks: React.ReactNode) => <bdi dir="ltr">{chunks}</bdi>;

/** One signed Breakdown line. `amount` is the line's size; `sign` is its
 * role in the sum, shown with a true minus sign. */
function BreakdownLine({
  label,
  sign,
  amount,
  currency,
}: {
  label: string;
  sign: "+" | "−";
  amount: number;
  currency: string;
}) {
  // A negative left-over is already "minus" money: show it as − |x|.
  const shownSign = amount < 0 ? (sign === "+" ? "−" : "+") : sign;
  // A line with nothing on it fades, so the lines that moved stand out.
  const zero = amount === 0;
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className={`text-body ${zero ? "text-neutral-400" : "text-neutral-600"}`}>{label}</dt>
      <dd
        dir="ltr"
        className={`whitespace-nowrap text-body tabular-nums ${zero ? "text-neutral-400" : "text-neutral-800"}`}
      >
        {shownSign}
        <Amount milliunits={Math.abs(amount)} currency={currency} />
      </dd>
    </div>
  );
}

/**
 * The Ready to Assign card at the top of the budget page (a pill in the
 * month toolbar before the Mint redesign, #292), and the drawer it opens
 * (#121, design from #136): a right-hand panel from
 * `md` up and a bottom sheet on phones. The drawer shows the month's
 * figure, its state and the Breakdown, whose lines add up to the total
 * (ADR 0009). An earlier month shows its own figure, so it has no
 * "Assigned in future months" line.
 *
 * Below the Breakdown sits the collapsible Month summary (#181, #227),
 * then the Next-Month Warning (#226) callout when next month would start
 * negative; Assign money moves money from Ready to Assign into a category
 * (#217, #136).
 */
export function ReadyToAssignPill({
  breakdown,
  currency,
  month,
  monthName,
  nextMonthName,
  previousMonthName,
  isPast,
  categoryOptions,
  transferAvailable,
  setExpectedIncome,
  nextMonthWarning: warning,
  summary,
}: {
  breakdown: ReadyToAssignBreakdown;
  currency: string;
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  /** Every category money can be assigned to, grouped, with its Available. */
  categoryOptions: GroupOption[];
  transferAvailable: (formData: FormData) => Promise<void>;
  /** Sets Expected Income from the viewed month on (#184). */
  setExpectedIncome: (formData: FormData) => Promise<void>;
  /** The viewed month, e.g. "November 2026". */
  monthName: string;
  /** The month after it, e.g. "December 2026" — for the warning title. */
  nextMonthName: string;
  /** The month before it, e.g. "October 2026". */
  previousMonthName: string;
  /** Whether the viewed month is before the current one. */
  isPast: boolean;
  /** Next-Month Warning (#226), or null when hidden. */
  nextMonthWarning: NextMonthWarning | null;
  /** The viewed month's Month Summary (#227). */
  summary: MonthSummary;
}) {
  const [open, setOpen] = useState(false);
  const [lastRun, setLastRun] = useState<AutoAssignDone | null>(null);
  // The drawer's Auto-Assign covers the whole Budget (#219).
  const autoAssign = useAutoAssign();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { state } = breakdown;
  const style = READY_TO_ASSIGN_STYLE[state];

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const trigger = triggerRef.current;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !fromNestedDialog(e.target)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      trigger?.focus();
    };
  }, [open]);

  function close() {
    setOpen(false);
  }

  return (
    <>
      <ReadyToAssignTrigger
        triggerRef={triggerRef}
        open={open}
        onOpen={() => setOpen(true)}
        state={state}
        style={style}
        total={breakdown.total}
        currency={currency}
        warn={warning !== null}
      />

      {open &&
        createPortal(
          <ReadyToAssignDrawer
            closeRef={closeRef}
            onClose={close}
            style={style}
            breakdown={breakdown}
            currency={currency}
            month={month}
            monthName={monthName}
            nextMonthName={nextMonthName}
            previousMonthName={previousMonthName}
            isPast={isPast}
            categoryOptions={categoryOptions}
            transferAvailable={transferAvailable}
            setExpectedIncome={setExpectedIncome}
            warning={warning}
            summary={summary}
            onAutoAssignDone={(done) => {
              close();
              setLastRun(done);
            }}
          />,
          document.body,
        )}

      {autoAssign && (
        <AutoAssignToasts
          run={lastRun}
          currency={currency}
          undoAutoAssign={autoAssign.undo}
          onRunClosed={() => setLastRun(null)}
        />
      )}
    </>
  );
}

/** Drawer shell, actions first (Mint redesign, #292): figure, optional
 * Next-Month Warning, Assign money, Auto-Assign, then the Breakdown and
 * Month summary, which fold away (open in the desktop panel, folded in the
 * phone sheet). */
function ReadyToAssignDrawer({
  closeRef,
  onClose,
  style,
  breakdown,
  currency,
  month,
  monthName,
  nextMonthName,
  previousMonthName,
  isPast,
  categoryOptions,
  transferAvailable,
  warning,
  summary,
  setExpectedIncome,
  onAutoAssignDone,
}: {
  closeRef: Ref<HTMLButtonElement>;
  onClose: () => void;
  style: StateStyle;
  breakdown: ReadyToAssignBreakdown;
  currency: string;
  month: string;
  monthName: string;
  nextMonthName: string;
  previousMonthName: string;
  isPast: boolean;
  categoryOptions: GroupOption[];
  transferAvailable: (formData: FormData) => Promise<void>;
  warning: NextMonthWarning | null;
  summary: MonthSummary;
  setExpectedIncome: (formData: FormData) => Promise<void>;
  onAutoAssignDone: (done: AutoAssignDone) => void;
}) {
  const autoAssign = useAutoAssign();
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-neutral-800/30" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ready-to-assign-title"
        className="absolute inset-x-0 bottom-0 max-h-sheet overflow-y-auto rounded-t-lg border border-neutral-200 bg-neutral-0 p-300 shadow-lg md:inset-y-0 md:start-auto md:end-0 md:max-h-none md:w-96 md:rounded-none md:rounded-s-lg"
      >
        <DrawerHeader monthName={monthName} closeRef={closeRef} onClose={onClose} />
        <StateCard state={breakdown.state} style={style} total={breakdown.total} currency={currency} />

        {warning && (
          <NextMonthWarningCallout
            warning={warning}
            currency={currency}
            month={month}
            monthName={monthName}
            nextMonthName={nextMonthName}
            categoryOptions={categoryOptions}
            transferAvailable={transferAvailable}
          />
        )}

        <AssignMoneyForm
          total={breakdown.total}
          currency={currency}
          month={month}
          groups={categoryOptions}
          transferAvailable={transferAvailable}
          onDone={onClose}
        />

        {autoAssign && (
          <div className="mt-300">
            <AutoAssignMenu
              categories={autoAssign.categories}
              limit={autoAssign.limit}
              month={month}
              currency={currency}
              autoAssign={autoAssign.run}
              onDone={onAutoAssignDone}
              compact
            />
          </div>
        )}

        <div className="mt-300 border-t border-neutral-200">
          <BreakdownList
            breakdown={breakdown}
            style={style}
            currency={currency}
            monthName={monthName}
            previousMonthName={previousMonthName}
            isPast={isPast}
          />
          <MonthSummarySection
            summary={summary}
            currency={currency}
            month={month}
            setExpectedIncome={setExpectedIncome}
          />
        </div>
      </div>
    </div>
  );
}

/** The summary row of the drawer's folding sections (Breakdown, Month
 * summary). */
const FOLD_SUMMARY =
  "flex cursor-pointer list-none items-center justify-between rounded-sm text-small font-medium uppercase tracking-wide text-neutral-600 [&::-webkit-details-marker]:hidden";

/** The drawer's desktop layout starts at Tailwind's `md`. */
const DESKTOP_QUERY = "(min-width: 768px)";

/** Expanded in the desktop panel, collapsed in the phone bottom sheet
 * (#227). The drawer only renders on the client, after a click. */
function startsExpanded(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(DESKTOP_QUERY).matches
    : true;
}

/** One Month summary line. A table row, not a <dl> entry: the drawer's
 * only description list is the Breakdown. */
function SummaryLine({
  label,
  amount,
  currency,
  className = "text-neutral-800",
  total = false,
}: {
  label: string;
  amount: number;
  currency: string;
  className?: string;
  total?: boolean;
}) {
  const border = total ? "border-t border-neutral-200 font-semibold" : "";
  return (
    <tr className={border}>
      <th scope="row" className={`py-1 text-start text-body ${total ? "text-neutral-800" : "font-normal text-neutral-600"}`}>
        {label}
      </th>
      <td className={`whitespace-nowrap py-1 text-end text-body tabular-nums ${className}`}>
        <Amount milliunits={amount} currency={currency} />
      </td>
    </tr>
  );
}

/**
 * The Month summary (#181, #227): Carried Over + Assigned + Activity =
 * Available across every category, hidden ones, Payment Categories and
 * Uncategorized included, then the month's overspending and target totals.
 * The overspending lines are hidden at $0; next month's Cost to Be Me only
 * shows when it's higher.
 */
function MonthSummarySection({
  summary,
  currency,
  month,
  setExpectedIncome,
}: {
  summary: MonthSummary;
  currency: string;
  month: string;
  setExpectedIncome: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(startsExpanded);
  const t = useTranslations("budget.monthSummary");
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      aria-label={t("title")}
      className="border-t border-neutral-200 py-200"
    >
      <summary className={FOLD_SUMMARY}>
        {t("title")}
        <Icon name={open ? "expand_less" : "expand_more"} />
      </summary>
      <table className="mt-1 w-full">
        <tbody>
          <SummaryLine label={t("carriedOver")} amount={summary.carriedOver} currency={currency} />
          <SummaryLine label={t("assigned")} amount={summary.assigned} currency={currency} />
          <SummaryLine label={t("activity")} amount={summary.activity} currency={currency} />
          <SummaryLine label={t("available")} amount={summary.available} currency={currency} total />
          {summary.cashOverspending !== 0 && (
            <SummaryLine
              label={t("cashOverspending")}
              amount={summary.cashOverspending}
              currency={currency}
              className="text-target-overspent-fg"
            />
          )}
          {summary.creditOverspending !== 0 && (
            <SummaryLine
              label={t("creditOverspending")}
              amount={summary.creditOverspending}
              currency={currency}
              className="text-target-credit-fg"
            />
          )}
          <SummaryLine label={t("underfunded")} amount={summary.underfunded} currency={currency} />
          <SummaryLine label={t("costToBeMe")} amount={summary.costToBeMe} currency={currency} />
          {summary.nextMonthCostToBeMe !== null && (
            <SummaryLine
              label={t("nextMonthCostToBeMe")}
              amount={summary.nextMonthCostToBeMe}
              currency={currency}
            />
          )}
        </tbody>
      </table>
      <ExpectedIncomeLines
        summary={summary}
        currency={currency}
        month={month}
        setExpectedIncome={setExpectedIncome}
      />
    </details>
  );
}

/**
 * Expected Income and how it compares with Cost to Be Me (#184, ADR 0017):
 * the one figure in the Month summary the user types in. It applies from
 * the viewed month on, and an empty field clears it. The Surplus or
 * Shortfall line only shows once a figure is set; its label, not just its
 * colour, says which. Rows here are not table rows, so the summary's table
 * keeps only the derived lines.
 */
function ExpectedIncomeLines({
  summary,
  currency,
  month,
  setExpectedIncome,
}: {
  summary: MonthSummary;
  currency: string;
  month: string;
  setExpectedIncome: (formData: FormData) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [amountInput, setAmountInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { expectedIncome, expectedIncomeLeftOver: leftOver } = summary;
  const t = useTranslations("budget.expectedIncome");
  const tCommon = useTranslations("common");

  function startEditing() {
    setAmountInput(expectedIncome === null ? "" : String(milliunitsToNumber(expectedIncome)));
    setError(null);
    setEditing(true);
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        await setExpectedIncome(formData);
        setEditing(false);
      } catch {
        setError(t("saveError"));
      }
    });
  }

  return (
    <div className="mt-1 border-t border-neutral-200 pt-1">
      {editing ? (
        <form onSubmit={handleSubmit} aria-label={t("label")} className="flex items-center gap-2 py-1">
          <input type="hidden" name="month" value={month} />
          <label htmlFor="expected-income-amount" className="flex-1 text-body text-neutral-600">
            {t("label")}
          </label>
          <MoneyInput
            id="expected-income-amount"
            name="amount"
            currency={currency}
            min="0"
            autoFocus
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="w-28 rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
          />
          <button
            type="submit"
            disabled={pending}
            className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {tCommon("save")}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
          >
            {tCommon("cancel")}
          </button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-4 py-1">
          <span className="text-body text-neutral-600">{t("label")}</span>
          <button
            type="button"
            onClick={startEditing}
            className="whitespace-nowrap rounded-sm px-1 text-body tabular-nums text-neutral-800 hover:bg-neutral-100"
          >
            {expectedIncome === null
              ? t.rich("set", { sr: (chunks) => <span className="sr-only">{chunks}</span> })
              : t.rich("edit", {
                  sr: (chunks) => <span className="sr-only">{chunks}</span>,
                  ltr,
                  amount: formatMilliunits(expectedIncome, currency),
                })}
          </button>
        </div>
      )}
      {leftOver !== null && (
        <div className="flex items-center justify-between gap-4 py-1">
          <span className="text-body text-neutral-600">{leftOver >= 0 ? t("surplus") : t("shortfall")}</span>
          <span
            className={`whitespace-nowrap text-body tabular-nums ${
              leftOver >= 0 ? "text-target-funded-fg" : "text-target-overspent-fg"
            }`}
          >
            <Amount milliunits={Math.abs(leftOver)} currency={currency} />
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="text-small text-target-overspent-fg">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The drawer's Assign money form (#136): an amount, prefilled with all of
 * Ready to Assign when it's positive, and a category, with a preview of
 * both figures afterwards. Assigning more than there is turns the preview
 * red but stays allowed (#134). All arithmetic is in milliunits.
 */
function AssignMoneyForm({
  total,
  currency,
  month,
  groups,
  transferAvailable,
  onDone,
}: {
  total: number;
  currency: string;
  month: string;
  groups: GroupOption[];
  transferAvailable: (formData: FormData) => Promise<void>;
  onDone: () => void;
}) {
  const categories = groups.flatMap((group) => group.categories);
  const [amountInput, setAmountInput] = useState(() => prefillAmount(total));
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  const t = useTranslations("budget.assignMoney");

  if (categories.length === 0) return null;

  const amount = Math.max(0, numberToMilliunits(Number(amountInput) || 0));
  const category = categories.find((c) => c.id === categoryId) ?? categories[0];
  const readyAfter = total - amount;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      await transferAvailable(formData);
      onDone();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-300 space-y-2" aria-label={t("title")}>
      <h3 className="text-small font-medium uppercase tracking-wide text-neutral-600">
        {t("title")}
      </h3>
      <input type="hidden" name="fromCategoryId" value={READY_TO_ASSIGN} />
      <input type="hidden" name="month" value={month} />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-small text-neutral-600" htmlFor="assign-amount">
            {t("amount")}
          </label>
          <MoneyInput
            id="assign-amount"
            name="amount"
            currency={currency}
            min="0.01"
            required
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-200 bg-neutral-0 px-3 py-2 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
          />
        </div>
        <div>
          <label className="block text-small text-neutral-600" htmlFor="assign-to">
            {t("to")}
          </label>
          <select
            id="assign-to"
            name="toCategoryId"
            required
            value={category.id}
            onChange={(e) => setCategoryId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-200 bg-neutral-0 px-3 py-2 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
          >
            <AvailableOptions groups={groups} currency={currency} />
          </select>
        </div>
      </div>

      <AssignPreview
        readyAfter={readyAfter}
        categoryName={category.name}
        categoryAfter={category.available + amount}
        currency={currency}
      />
      <AssignButton pending={pending} disabled={amount <= 0} label={pending ? t("assigning") : t("assign")} />
    </form>
  );
}

/** What Ready to Assign and the chosen category will be after assigning.
 * Not a <dl>: the drawer's only description list is the Breakdown. */
function AssignPreview({
  readyAfter,
  categoryName,
  categoryAfter,
  currency,
}: {
  readyAfter: number;
  categoryName: string;
  categoryAfter: number;
  currency: string;
}) {
  const t = useTranslations("budget.assignMoney");
  const overAssigned = readyAfter < 0;
  const readyClass = overAssigned ? "font-semibold text-target-overspent-fg" : "text-neutral-800";
  return (
    <>
      <div aria-label={t("afterAssigning")} className="rounded-lg bg-neutral-100 px-3 py-2 text-small">
        <p className="flex justify-between gap-2">
          <span className="text-neutral-600">{t("readyAfter")}</span>
          <span className={`tabular-nums ${readyClass}`}>
            <Amount milliunits={readyAfter} currency={currency} />
          </span>
        </p>
        <p className="flex justify-between gap-2">
          <span className="text-neutral-600">
            {t.rich("categoryAfter", { category: categoryName, bdi: (chunks) => <bdi>{chunks}</bdi> })}
          </span>
          <span className="tabular-nums text-neutral-800">
            <Amount milliunits={categoryAfter} currency={currency} />
          </span>
        </p>
      </div>
      {overAssigned && (
        <p role="status" className="text-small text-target-overspent-fg">
          {t("overAssigned")}
        </p>
      )}
    </>
  );
}

/** The amount Assign money starts with: all of Ready to Assign when it's
 * positive, otherwise empty. */
function prefillAmount(total: number): string {
  return total > 0 ? String(milliunitsToNumber(total)) : "";
}

function AssignButton({ pending, disabled, label }: { pending: boolean; disabled: boolean; label: string }) {
  return (
    <div className="flex justify-end">
      <button
        type="submit"
        disabled={pending || disabled}
        className="rounded-lg bg-brand-700 px-4 py-2 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
      >
        {label}
      </button>
    </div>
  );
}

/**
 * Whether a key event came from a popover opened over the drawer (Move
 * Money from the warning callout, #226). Those portal to `document.body`
 * and close themselves on Escape, so the drawer stays open.
 */
function fromNestedDialog(target: EventTarget | null): boolean {
  const dialog = target instanceof Element ? target.closest('[role="dialog"]') : null;
  return dialog !== null && dialog.getAttribute("aria-labelledby") !== "ready-to-assign-title";
}

/** The drawer's month title and close button. */
function DrawerHeader({
  monthName,
  closeRef,
  onClose,
}: {
  monthName: string;
  closeRef: Ref<HTMLButtonElement>;
  onClose: () => void;
}) {
  const t = useTranslations("common");
  return (
    <div className="mb-200 flex items-center justify-between">
      <h2 id="ready-to-assign-title" className="text-h3 text-neutral-800">
        {monthName}
      </h2>
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        className="rounded-sm p-1 text-neutral-600 hover:bg-neutral-100"
      >
        <Icon name="close" label={t("close")} />
      </button>
    </div>
  );
}

/** The month's figure, coloured by its state, with the state's hint. */
function StateCard({
  state,
  style,
  total,
  currency,
}: {
  state: ReadyToAssignState;
  style: StateStyle;
  total: number;
  currency: string;
}) {
  const t = useTranslations("budget.readyToAssign.states");
  return (
    <div className={`rounded-lg p-200 ${style.fill}`}>
      <div className="flex items-center gap-1 text-small font-medium">
        <Icon name={style.icon} />
        {t(`${state}.label`)}
      </div>
      <div className="text-display tabular-nums">
        <Amount milliunits={total} currency={currency} />
      </div>
      <p className="text-small">{t(`${state}.hint`)}</p>
    </div>
  );
}

/** The Breakdown, whose signed lines add up to the total (ADR 0009). An
 * earlier month has no "Assigned in future months" line. */
function BreakdownList({
  breakdown,
  style,
  currency,
  monthName,
  previousMonthName,
  isPast,
}: {
  breakdown: ReadyToAssignBreakdown;
  style: StateStyle;
  currency: string;
  monthName: string;
  previousMonthName: string;
  isPast: boolean;
}) {
  const [open, setOpen] = useState(startsExpanded);
  const t = useTranslations("budget.readyToAssign");
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} aria-label={t("breakdown")} className="py-200">
      <summary className={FOLD_SUMMARY}>
        {t("breakdown")}
        <span className="flex items-center gap-1 normal-case tracking-normal">
          {!open && (
            <span dir="ltr" className="tabular-nums text-neutral-800">
              =<Amount milliunits={breakdown.total} currency={currency} />
            </span>
          )}
          <Icon name={open ? "expand_less" : "expand_more"} />
        </span>
      </summary>
      <dl className="mt-1">
        <BreakdownLine
          label={t("leftOver", { month: previousMonthName })}
          sign="+"
          amount={breakdown.leftOver}
          currency={currency}
        />
        <BreakdownLine
          label={t("inflow", { month: monthName })}
          sign="+"
          amount={breakdown.inflow}
          currency={currency}
        />
        <BreakdownLine
          label={t("cashOverspending", { month: previousMonthName })}
          sign="−"
          amount={breakdown.overspent}
          currency={currency}
        />
        <BreakdownLine
          label={t("assigned", { month: monthName })}
          sign="−"
          amount={breakdown.assigned}
          currency={currency}
        />
        {!isPast && (
          <BreakdownLine
            label={t("assignedFuture")}
            sign="−"
            amount={breakdown.assignedFuture}
            currency={currency}
          />
        )}
        <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-neutral-200 pt-2">
          <dt className="text-body font-semibold text-neutral-800">{t("total")}</dt>
          <dd
            dir="ltr"
            className={`whitespace-nowrap rounded-sm px-1 text-body font-semibold tabular-nums ${style.fill}`}
          >
            =<Amount milliunits={breakdown.total} currency={currency} />
          </dd>
        </div>
      </dl>
    </details>
  );
}

/** The element id of the Ready to Assign card, which the toolbar's sticky
 * amount watches to know when the card has scrolled away. */
export const READY_TO_ASSIGN_CARD_ID = "ready-to-assign-card";

/**
 * The Ready to Assign card at the top of the budget (Mint redesign, #292;
 * it was a small pill in the month toolbar): the state's label, the
 * month's figure in large type and the state's hint, filled with the
 * state's colour. The whole card opens the drawer. An optional red dot
 * marks the Next-Month Warning (#226).
 */
function ReadyToAssignTrigger({
  triggerRef,
  open,
  onOpen,
  state,
  style,
  total,
  currency,
  warn,
}: {
  triggerRef: Ref<HTMLButtonElement>;
  open: boolean;
  onOpen: () => void;
  state: ReadyToAssignState;
  style: StateStyle;
  total: number;
  currency: string;
  warn: boolean;
}) {
  const t = useTranslations("budget.readyToAssign");
  const label = t(`states.${state}.label`);
  return (
    <button
      ref={triggerRef}
      id={READY_TO_ASSIGN_CARD_ID}
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={
        warn ? t("pillWarningLabel", { label, amount: formatMilliunits(total, currency) }) : undefined
      }
      title={warn ? t("nextMonthNegative") : undefined}
      className={`relative flex w-full items-center gap-200 rounded-xl px-200 py-200 text-start transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:px-300 ${style.fill}`}
    >
      <span className="hidden size-12 shrink-0 place-items-center rounded-full bg-neutral-0/60 text-h3 sm:grid">
        <Icon name={style.icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-small font-medium">
          <span className="sm:hidden">
            <Icon name={style.icon} />
          </span>
          {label}
        </span>
        <span className="block text-h1 font-bold leading-tight tabular-nums sm:text-display">
          <Amount milliunits={total} currency={currency} />
        </span>
        <span className="block text-small opacity-80">{t(`states.${state}.hint`)}</span>
      </span>
      <span className="hidden shrink-0 items-center gap-1 rounded-full bg-neutral-0/70 px-3 py-1.5 text-body font-medium sm:flex">
        {t("openDetails")}
        <Icon name="chevron_right" className="rtl:rotate-180" />
      </span>
      {warn ? (
        <span
          aria-hidden="true"
          className="absolute end-2 top-2 size-3 rounded-full bg-danger ring-2 ring-neutral-0"
        />
      ) : null}
    </button>
  );
}

/**
 * Red callout under the Breakdown when next month would start negative
 * (#226 / #183). Category links open Move Money (Into); Uncategorized
 * links to its transactions for the month.
 */
function NextMonthWarningCallout({
  warning,
  currency,
  month,
  monthName,
  nextMonthName,
  categoryOptions,
  transferAvailable,
}: {
  warning: NextMonthWarning;
  currency: string;
  month: string;
  monthName: string;
  nextMonthName: string;
  categoryOptions: GroupOption[];
  transferAvailable: (formData: FormData) => Promise<void>;
}) {
  const uncategorizedHref = activityTransactionsHref(UNCATEGORIZED, month);
  const t = useTranslations("budget.nextMonthWarning");

  return (
    <div
      role="status"
      aria-label={t("ariaLabel")}
      className="mt-300 rounded-lg bg-target-overspent-bg p-200 text-target-overspent-fg"
    >
      <p className="text-body font-semibold">
        {t.rich("title", {
          nextMonth: nextMonthName,
          amount: formatMilliunits(warning.nextMonthReadyToAssign, currency),
          ltr,
        })}
      </p>
      <p className="mt-1 text-small">
        {t.rich("body", {
          amount: formatMilliunits(warning.cashOverspending, currency),
          month: monthName,
          nextMonth: nextMonthName,
          ltr,
        })}
      </p>
      <ul className="mt-2 space-y-1 text-small">
        {warning.categories.map((category) => {
          const amount = (
            <span className="tabular-nums">
              <Amount milliunits={-category.overspending} currency={currency} />
            </span>
          );
          if (category.id === null) {
            return (
              <li key="uncategorized">
                <Link href={uncategorizedHref} className="font-medium underline-offset-2 hover:underline">
                  {t("uncategorized")} {amount}
                </Link>
              </li>
            );
          }
          const available =
            categoryOptions.flatMap((g) => g.categories).find((c) => c.id === category.id)?.available ??
            -category.overspending;
          return (
            <li key={category.id}>
              <MoveMoneyPopover
                categoryId={category.id}
                categoryName={category.name}
                month={month}
                currency={currency}
                available={available}
                groups={categoryOptions}
                transferAvailable={transferAvailable}
                defaultDirection="in"
              >
                <bdi>{category.name}</bdi> {amount}
              </MoveMoneyPopover>
            </li>
          );
        })}
        {warning.moreCount > 0 && <li>{t("more", { count: warning.moreCount })}</li>}
      </ul>
    </div>
  );
}
