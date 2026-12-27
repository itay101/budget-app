"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { formatMilliunits } from "@/lib/money";
import { SPENDING_GROUP_IDS, type SpendingGroupId } from "@/lib/spendingGroups";
import { spendingByGroup, type PayeeSpend } from "@/lib/statementSpending";
import { groupsFromAnswer, normalizeSortAnswer, payeesToSort, sortRequestNames } from "@/lib/payeeSorting";
import { inputClass, primaryButtonClass, quietButtonClass } from "./styles";

export type SortPayees = (input: { budgetId: string; names: string[] }) => Promise<unknown>;

type SortState = "sorting" | "sorted" | "manual";

// How many payees show before "Show all".
const SHOWN_PAYEES = 25;

/** What each group comes to a month, biggest first. */
function GroupSummary({ payees, groups, months, currency }: {
  payees: PayeeSpend[];
  groups: Record<string, SpendingGroupId>;
  months: number;
  currency: string;
}) {
  const t = useTranslations("statements");
  const totals = spendingByGroup(payees, groups, months);
  return (
    <div className="space-y-1">
      <p className="text-small font-medium text-neutral-700">{t("spending.byGroup", { months })}</p>
      <ul data-testid="spending-groups" className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
        {totals.map((g) => (
          <li key={g.group} className="flex justify-between gap-2 px-200 py-1.5 text-body">
            <span className="text-neutral-800">{t(`groups.${g.group}`)}</span>
            <span dir="ltr" className="text-neutral-700">
              {t("spending.perMonth", { amount: formatMilliunits(g.monthlyAverage, currency) })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One payee: what was spent there and its group, which the user can change. */
function PayeeRow({ payee, group, months, currency, onChange }: {
  payee: PayeeSpend;
  group: SpendingGroupId;
  months: number;
  currency: string;
  onChange: (group: SpendingGroupId) => void;
}) {
  const t = useTranslations("statements");
  return (
    <li data-testid="spending-payee" className="flex flex-wrap items-center justify-between gap-2 py-1.5">
      <div className="min-w-0">
        <p className="truncate text-body text-neutral-800">{payee.name}</p>
        <p className="text-small text-neutral-600">
          {payee.cardLump
            ? t("spending.cardLump")
            : t("spending.payeeTotal", { amount: formatMilliunits(Math.round(payee.total / months), currency) })}
        </p>
      </div>
      <select
        value={group}
        onChange={(e) => onChange(e.target.value as SpendingGroupId)}
        aria-label={t("spending.groupFor", { name: payee.name })}
        className={inputClass + " w-48 max-w-full"}
      >
        {SPENDING_GROUP_IDS.map((id) => (
          <option key={id} value={id}>
            {t(`groups.${id}`)}
          </option>
        ))}
      </select>
    </li>
  );
}

/** Payees by spend with their groups; the first SHOWN_PAYEES, then all on request. */
function PayeeList({ payees, groups, months, currency, onChange }: {
  payees: PayeeSpend[];
  groups: Record<string, SpendingGroupId>;
  months: number;
  currency: string;
  onChange: (key: string, group: SpendingGroupId) => void;
}) {
  const t = useTranslations("statements");
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? payees : payees.slice(0, SHOWN_PAYEES);
  return (
    <>
      <ul className="divide-y divide-neutral-200">
        {shown.map((payee) => (
          <PayeeRow
            key={payee.key}
            payee={payee}
            group={groups[payee.key] ?? "other"}
            months={months}
            currency={currency}
            onChange={(group) => onChange(payee.key, group)}
          />
        ))}
      </ul>
      {!showAll && payees.length > SHOWN_PAYEES && (
        <button type="button" onClick={() => setShowAll(true)} className={quietButtonClass}>
          {t("spending.showAll", { count: payees.length })}
        </button>
      )}
    </>
  );
}

/** Where sorting starts: done already, waiting on the AI, or the user's to do. */
function initialSortState(sorted: boolean, aiSorting: boolean, count: number): SortState {
  if (sorted) return "sorted";
  return aiSorting && count > 0 ? "sorting" : "manual";
}

/**
 * Asks the app's AI for each payee's group once (docs/adr/0029), unless an
 * analysis saved earlier was sorted already (ADR 0032). Groups the user
 * already chose win over the answer. "manual" when sorting is off, there's
 * nothing to send, or no usable answer came back.
 */
function usePayeeSorting(
  budgetId: string,
  toSort: PayeeSpend[],
  aiSorting: boolean,
  sortStatementPayees: SortPayees,
  initial: { groups: Record<string, SpendingGroupId>; sorted: boolean },
) {
  const [sortState, setSortState] = useState<SortState>(() => initialSortState(initial.sorted, aiSorting, toSort.length));
  const [groups, setGroups] = useState<Record<string, SpendingGroupId>>(initial.groups);
  const ask = aiSorting && !initial.sorted;

  useEffect(() => {
    if (!ask || toSort.length === 0) return;
    let current = true;
    sortStatementPayees({ budgetId, names: sortRequestNames(toSort) })
      .catch(() => null)
      .then((raw) => {
        if (!current) return;
        const sorted = groupsFromAnswer(toSort, normalizeSortAnswer(raw, toSort.length));
        setGroups((mine) => ({ ...sorted, ...mine }));
        setSortState(Object.keys(sorted).length > 0 ? "sorted" : "manual");
      });
    return () => {
      current = false;
    };
  }, [ask, toSort, budgetId, sortStatementPayees]);

  const setGroup = (key: string, group: SpendingGroupId) => setGroups((current) => ({ ...current, [key]: group }));
  return { sortState, groups, setGroup };
}

/** Where sorting stands, and what's sent when it's on. */
function SortStatus({ sortState, count, aiSorting }: { sortState: SortState; count: number; aiSorting: boolean }) {
  const t = useTranslations("statements.spending");
  return (
    <>
      {sortState === "sorting" ? (
        <p role="status" className="text-body text-neutral-600">
          {t("sorting", { count })}
        </p>
      ) : (
        <p className="text-body text-neutral-800">{t(sortState === "sorted" ? "sorted" : "manual")}</p>
      )}
      {aiSorting && <p className="text-small text-neutral-600">{t("sent")}</p>}
    </>
  );
}

/**
 * Spending, sorted into groups (#343): payee names only go to the app's own
 * AI (docs/adr/0029), and the user can change any group. With sorting off
 * or failed, every payee starts as Other for the user to sort. Each change
 * goes to `onChange`, which saves the analysis (ADR 0032).
 */
export function StatementSpendingStep({
  budgetId,
  payees,
  months,
  initial,
  currency,
  aiSorting,
  sortStatementPayees,
  onChange,
  onContinue,
}: {
  budgetId: string;
  payees: PayeeSpend[];
  months: number;
  /** The groups as saved, and whether the AI already sorted them. */
  initial: { groups: Record<string, SpendingGroupId>; sorted: boolean };
  currency: string;
  aiSorting: boolean;
  sortStatementPayees: SortPayees;
  onChange: (groups: Record<string, SpendingGroupId>, sorted: boolean) => void;
  /** On to goals, with the groups as they stand. */
  onContinue: (groups: Record<string, SpendingGroupId>) => void;
}) {
  const t = useTranslations("statements");
  const toSort = useMemo(() => payeesToSort(payees), [payees]);
  const { sortState, groups, setGroup } = usePayeeSorting(budgetId, toSort, aiSorting, sortStatementPayees, initial);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (sortState !== "sorting") onChangeRef.current(groups, sortState === "sorted");
  }, [groups, sortState]);

  return (
    <div className="space-y-200">
      <SortStatus sortState={sortState} count={toSort.length} aiSorting={aiSorting && !initial.sorted} />
      {payees.length === 0 ? (
        <p className="text-body text-neutral-600">{t("spending.none")}</p>
      ) : (
        <>
          <GroupSummary payees={payees} groups={groups} months={months} currency={currency} />
          <PayeeList payees={payees} groups={groups} months={months} currency={currency} onChange={setGroup} />
        </>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link href="/budget" className={quietButtonClass}>
          {t("done.toBudget")}
        </Link>
        <button
          type="button"
          disabled={sortState === "sorting"}
          onClick={() => onContinue(groups)}
          className={primaryButtonClass}
        >
          {t("spending.toGoals")}
        </button>
      </div>
    </div>
  );
}
