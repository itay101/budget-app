"use client";

import { useTranslations } from "next-intl";
import { formatMilliunits } from "@/lib/money";
import {
  blankSplitLine,
  splitLineAmount,
  splitRemaining,
  type SplitLineDraft,
} from "@/lib/splitLines";
import { transferCategoryRule } from "@/lib/transfers";
import { CategoryOptions } from "@/components/CategoryOptions";
import { Icon } from "@/components/Icon";
import { MoneyInput } from "@/components/MoneyInput";

type CategoryOption = { id: string; name: string };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };
type TransferAccountOption = { id: string; name: string; onBudget: boolean };

const lineInputClass =
  "w-full rounded-sm border border-neutral-200 bg-neutral-0 px-1 py-0.5 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

/**
 * The lines of a split transaction (#244 / ADR 0016), under its row in the
 * register. Each line has an optional Transfer account, a category (none
 * for an on ↔ on Transfer, per ADR 0007), a memo and an amount. Remaining
 * is the transaction's total minus the lines; the row can only save once
 * it's exactly zero.
 */
export function SplitLinesEditor({
  lines,
  onChange,
  total,
  categoryGroups,
  transferAccounts,
  accountOnBudget,
  currency,
}: {
  lines: SplitLineDraft[];
  onChange: (lines: SplitLineDraft[]) => void;
  total: number;
  categoryGroups: GroupOption[];
  /** The other open accounts a line can transfer to. */
  transferAccounts: TransferAccountOption[];
  accountOnBudget: boolean;
  currency: string;
}) {
  const t = useTranslations();
  const remaining = splitRemaining(total, lines.map(splitLineAmount));

  function patch(index: number, fields: Partial<SplitLineDraft>) {
    onChange(lines.map((line, i) => (i === index ? { ...line, ...fields } : line)));
  }

  /** ADR 0007: a Transfer between two on-budget (or two off-budget)
   * accounts carries no category on either side. */
  function takesNoCategory(transferAccountId: string): boolean {
    const other = transferAccounts.find((a) => a.id === transferAccountId);
    if (!other) return false;
    const rule = transferCategoryRule(accountOnBudget, other.onBudget);
    return rule.from === "none" && rule.to === "none";
  }

  function changeTransfer(index: number, transferAccountId: string) {
    patch(index, { transferAccountId, ...(takesNoCategory(transferAccountId) ? { categoryId: "" } : {}) });
  }

  return (
    <div
      data-testid="split-lines"
      className="space-y-1 border-t border-dashed border-neutral-200 bg-neutral-50 px-200 py-2"
    >
      {lines.map((line, index) => {
        const categoryNone = takesNoCategory(line.transferAccountId);
        return (
          <div
            key={index}
            data-testid="split-line"
            className="grid grid-cols-2 items-center gap-2 md:grid-cols-[1fr_1fr_1fr_100px_100px_28px]"
          >
            <select
              aria-label={t("splits.lineTransfer")}
              value={line.transferAccountId}
              onChange={(e) => changeTransfer(index, e.target.value)}
              className={lineInputClass}
            >
              <option value="">{t("splits.noTransfer")}</option>
              {transferAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {t("splits.transferTo", { account: a.name })}
                </option>
              ))}
            </select>
            <CategoryOptions
              groups={categoryGroups}
              value={line.categoryId}
              onChange={(categoryId) => patch(index, { categoryId })}
              disabled={categoryNone}
              disabledLabel={t("splits.noCategory")}
              disabledTitle={t("transactions.transferNoCategory")}
              className={lineInputClass}
              ariaLabel={t("splits.lineCategory")}
            />
            <input
              type="text"
              aria-label={t("splits.lineMemo")}
              placeholder={t("transactions.columns.memo")}
              value={line.memo}
              onChange={(e) => patch(index, { memo: e.target.value })}
              className={lineInputClass}
            />
            <MoneyInput
              aria-label={t("splits.lineInflow")}
              currency={currency}
              placeholder="0.00"
              value={line.inflow}
              onChange={(e) => patch(index, { inflow: e.target.value, outflow: "" })}
              className={lineInputClass + " text-end text-success"}
            />
            <MoneyInput
              aria-label={t("splits.lineOutflow")}
              currency={currency}
              placeholder="0.00"
              value={line.outflow}
              onChange={(e) => patch(index, { outflow: e.target.value, inflow: "" })}
              className={lineInputClass + " text-end text-danger"}
            />
            <button
              type="button"
              onClick={() => onChange(lines.filter((_, i) => i !== index))}
              title={t("splits.removeLine")}
              className="justify-self-end rounded-sm p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
            >
              <Icon name="close" label={t("splits.removeLine")} className="text-[1.1em]" />
            </button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-small">
        <button
          type="button"
          onClick={() => onChange([...lines, blankSplitLine()])}
          className="flex items-center gap-1 rounded-sm px-2 py-1 font-medium text-brand-700 hover:bg-brand-700/10"
        >
          <Icon name="add" className="text-[1.1em]" />
          {t("splits.addLine")}
        </button>
        <span
          data-testid="split-remaining"
          className={remaining === 0 ? "text-neutral-600" : "font-medium text-danger"}
        >
          {t.rich("splits.remaining", {
            amount: formatMilliunits(remaining, currency),
            ltr: (chunks) => <span dir="ltr">{chunks}</span>,
          })}
        </span>
      </div>
    </div>
  );
}

/**
 * Shows or hides a saved split's lines under its row (#258). Labelled
 * rather than a bare chevron, so it reads as the way to open the lines.
 */
export function SplitLinesToggle({
  count,
  open,
  onToggle,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("splits");
  const label = open ? t("hideLines") : t("showLines", { count });
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-sm px-1 py-0.5 text-small font-medium text-brand-700 hover:bg-brand-700/10"
    >
      <Icon name={open ? "expand_less" : "expand_more"} className="text-[1.1em]" />
      {label}
    </button>
  );
}

/**
 * A split line listed as its own row under a category filter (ADR 0016):
 * read-only, with its split's date, payee and account, so the filtered
 * list adds up to the category's Activity. "Show split" drops the
 * category filter, which lists the whole split again.
 */
export function SplitLineListRow({
  date,
  payeeName,
  accountName,
  categoryName,
  memo,
  amount,
  currency,
  onShowSplit,
}: {
  date: string;
  payeeName: string;
  accountName?: string;
  categoryName: string;
  memo: string;
  amount: number;
  currency: string;
  onShowSplit: () => void;
}) {
  const t = useTranslations();
  const details = [
    accountName,
    payeeName || t("transactions.noPayee"),
    categoryName,
    t("splits.splitLine"),
    memo,
  ].filter(Boolean);
  return (
    <div
      data-testid="split-line-row"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-neutral-100 px-200 py-2 text-body last:border-b-0"
    >
      <span className="text-neutral-600">{date.slice(0, 10)}</span>
      <span className="text-neutral-800">{details.join(" · ")}</span>
      <span className={"ms-auto font-medium " + amountClass(amount)}>
        <bdi dir="ltr">{formatMilliunits(amount, currency)}</bdi>
      </span>
      <button
        type="button"
        onClick={onShowSplit}
        className="rounded-sm px-2 py-1 text-small font-medium text-brand-700 hover:bg-brand-700/10"
      >
        {t("splits.showSplit")}
      </button>
    </div>
  );
}

function amountClass(amount: number): string {
  return amount < 0 ? "text-neutral-800" : "text-success";
}
