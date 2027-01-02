import { useTranslations } from "next-intl";
import { formatMilliunitsLtr } from "@/lib/money";
import { parseBudgetMonth } from "@/lib/budgetMonth";
import { dueLabel, overspendBar, targetProgress, type TargetRowNumbers, type TargetText } from "@/lib/targetDisplay";
import type { TargetStatus } from "@/lib/targets";
import { Icon } from "@/components/Icon";
import { MoveMoneyPopover } from "@/components/MoveMoneyPopover";
import { TargetProgressBar } from "@/components/TargetProgressBar";
import { TARGET_STATUS_STYLE } from "@/components/targetStatusStyle";
import { useTargetText } from "@/components/useTargetText";

/** A funded or overfunded target needs nothing from the user, and its green
 * Available amount already says so, so its chip stays hidden (#415, like
 * YNAB, which only speaks up when a target needs money). */
const QUIET_STATUSES: ReadonlySet<TargetStatus> = new Set(["funded", "overfunded"]);

function TargetStatusChip({ status, children }: { status: TargetStatus; children?: React.ReactNode }) {
  const t = useTranslations("budget.target");
  const style = TARGET_STATUS_STYLE[status];
  if (QUIET_STATUSES.has(status)) return null;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-small font-medium ${style.chip}`}
    >
      <Icon name={style.icon} />
      <span className="truncate">{children ?? t(`status.${status}`)}</span>
    </span>
  );
}

/** The line under the bar: when the target is due, or "What the card owes"
 * for a Payment Category with no target (ADR 0042). */
function scheduleLabel(row: TargetRowNumbers, month: Date | null, text: TargetText): string {
  if (row.target) return month ? dueLabel(row.target, month, text) : "";
  return row.need ? text.t("cardOwes") : "";
}

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/** What the "more" chip needs to open Move money into the category (#399). */
export type TargetAssign = {
  categoryId: string;
  categoryName: string;
  available: number;
  groups: GroupOption[];
  transferAvailable: (formData: FormData) => Promise<void>;
};

/** What an underfunded target still needs this month, or 0. */
function stillNeeded(row: TargetRowNumbers, status: TargetStatus): number {
  return status === "underfunded" && row.need ? row.need.needed : 0;
}

/** "Add target" stays out of the way on wide screens until its row is
 * hovered or focused (Mint redesign, #292); it's faded, not removed, so
 * keyboards still reach it. Below `lg`, with no hover to rely on, it shows. */
const ADD_TARGET_CLASS =
  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-small text-neutral-600 transition-opacity hover:bg-brand-50 hover:text-brand-700 focus:opacity-100 lg:opacity-0 lg:group-hover/row:opacity-100 lg:group-focus-within/row:opacity-100";

/**
 * A budget row's Target cell (#171, variant C of #148): a labelled bar
 * ("$250 of $400" and when it's due, or "+$150 · 125%" when overspent)
 * beside a status chip in a fixed-width slot, so every row's bar has the
 * same width. Funded and overfunded targets leave the slot empty (#415). A category without a target shows "Add target". Clicking
 * either toggles the row's editor, except an underfunded target's "more"
 * chip: that opens Move money into the category with what it still needs
 * filled in, Ready to Assign first (#399, like YNAB).
 *
 * Sits in the row's grid: its own full-width line under the name below
 * `lg`, its own column from `lg` up.
 */
export function TargetCell({
  row,
  status,
  month: monthKey,
  currency,
  open,
  onToggle,
  assign,
}: {
  row: TargetRowNumbers;
  status: TargetStatus;
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  currency: string;
  open: boolean;
  onToggle: () => void;
  /** Lets the "more" chip fund the category; without it the chip opens the editor too. */
  assign?: TargetAssign;
}) {
  const text = useTargetText();
  const { t } = text;
  const month = parseBudgetMonth(monthKey);
  const fmt = (milliunits: number) => formatMilliunitsLtr(milliunits, currency);
  const overspend = overspendBar(row, fmt);
  const progress = month && targetProgress(row, month);
  const placement = "order-3 col-span-2 min-w-0 sm:order-none sm:col-span-4 sm:row-start-2 lg:col-span-1 lg:row-start-auto";

  // A Payment Category with no target still shows what its card owes (ADR 0042).
  if (!row.target && !overspend && !row.need) {
    return (
      <div className={placement}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={ADD_TARGET_CLASS}
        >
          <Icon name="add" /> {t("add")}
        </button>
      </div>
    );
  }

  const caption = progress && progress.of > 0 ? t("haveOf", { have: fmt(progress.have), of: fmt(progress.of) }) : "";
  const detail = overspend?.excessLabel ?? scheduleLabel(row, month, text);

  const needed = stillNeeded(row, status);
  const more = needed > 0 ? t("more", { amount: fmt(needed) }) : undefined;
  const chip = <TargetStatusChip status={status}>{more}</TargetStatusChip>;
  const fundable = Boolean(assign && more);

  return (
    <div className={`${placement} flex items-center gap-2`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={t("editLabel", { status: t(`status.${status}`) })}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-start hover:bg-neutral-100/60"
      >
        <span className="block min-w-0 flex-1">
          <TargetProgressBar status={status} fraction={progress?.fraction ?? 0} overspend={overspend} />
          <span className="mt-0.5 flex justify-between gap-2 text-small text-neutral-600">
            <span className="truncate tabular-nums">
              <bdi>{caption}</bdi>
            </span>
            <span className="shrink-0">
              <bdi>{detail}</bdi>
            </span>
          </span>
        </span>
        {!fundable && <span className="block w-36 shrink-0 text-end">{chip}</span>}
      </button>
      {assign && fundable && (
        <FundChip assign={assign} month={monthKey} currency={currency} needed={needed} title={t("assignNeeded", { amount: fmt(needed) })}>
          {chip}
        </FundChip>
      )}
    </div>
  );
}

/** The underfunded "more" chip as a Move money trigger, opening "Into" with what's still needed filled in (#399). */
function FundChip({
  assign,
  month,
  currency,
  needed,
  title,
  children,
}: {
  assign: TargetAssign;
  month: string;
  currency: string;
  needed: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <span className="block w-36 shrink-0 text-end">
      <MoveMoneyPopover
        categoryId={assign.categoryId}
        categoryName={assign.categoryName}
        month={month}
        currency={currency}
        available={assign.available}
        groups={assign.groups}
        transferAvailable={assign.transferAvailable}
        defaultDirection="in"
        lockDirection
        defaultAmount={needed}
        triggerStyle={{ title, className: "max-w-full rounded-full hover:ring-1 hover:ring-neutral-300 focus-visible:ring-2 focus-visible:ring-brand-700" }}
      >
        {children}
      </MoveMoneyPopover>
    </span>
  );
}
