"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Toast } from "@/components/Toast";
import { DrawerFold } from "@/components/DrawerFold";
import type { AutoAssignAction } from "@/components/ReadyToAssignContext";
import { formatMilliunits } from "@/lib/money";
import {
  addsMoney,
  AUTO_ASSIGN_OPTIONS,
  planRun,
  type AutoAssignCategory,
  type AutoAssignOption,
  type AutoAssignPlan,
} from "@/lib/autoAssign";
import { useFormatError } from "@/components/useServerAction";

/** The translator for budget.autoAssign, which the toast messages take. */
export type AutoAssignT = ReturnType<typeof useTranslations<"budget.autoAssign">>;

/** What a confirmed run hands back, for its toast and Undo. */
export interface AutoAssignDone {
  option: AutoAssignOption;
  month: string;
  applied: { categoryId: string; from: number; to: number }[];
  skipped: number;
  total: number;
}

function Amount({ milliunits, currency }: { milliunits: number; currency: string }) {
  return <bdi dir="ltr">{formatMilliunits(milliunits, currency)}</bdi>;
}

/** Why an option can't run now, or null when it can. With no money to add,
 * planRun funds no increases, so an option that adds money is off only when
 * it has nothing else to do; one whose run also frees money still runs (#147). */
function disabledReason(option: AutoAssignOption, plan: AutoAssignPlan, limit: number, t: AutoAssignT) {
  if (plan.rows.length > 0) return null;
  return addsMoney(option) && limit <= 0 ? t("noMoney") : t("nothingToChange");
}

/**
 * The Auto-Assign menu (#147): each option with what it would assign, a
 * read-only preview of every change, then Confirm. The preview comes from
 * planRun over the categories in scope; the server applies each row only if
 * it hasn't changed since (see the `autoAssign` action).
 */
export function AutoAssignMenu({
  categories,
  limit,
  month,
  currency,
  autoAssign,
  onDone,
  compact = false,
}: {
  /** The categories in scope, in display order. */
  categories: AutoAssignCategory[];
  /** The most a run may add (getBudgetMonthRows' autoAssignLimit). */
  limit: number;
  /** The viewed Budget Month, `YYYY-MM`. */
  month: string;
  currency: string;
  autoAssign: AutoAssignAction;
  onDone: (done: AutoAssignDone) => void;
  /** Chips for the options that can run, the rest behind "+N more"
   * (the Ready to Assign drawer, Mint redesign). Off: one row per option. */
  compact?: boolean;
}) {
  const [previewing, setPreviewing] = useState<AutoAssignOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const t = useTranslations("budget.autoAssign");
  const formatError = useFormatError();
  const tCommon = useTranslations("common");
  const plans = new Map(AUTO_ASSIGN_OPTIONS.map((option) => [option, planRun(option, categories, limit)]));

  if (previewing) {
    const plan = plans.get(previewing)!;
    const confirm = () =>
      startTransition(async () => {
        const formData = new FormData();
        formData.set("option", previewing);
        formData.set("month", month);
        formData.set("rows", JSON.stringify(plan.rows.map(({ categoryId, from, to }) => ({ categoryId, from, to }))));
        try {
          const result = await autoAssign(formData);
          const total = result.applied.reduce((sum, row) => sum + row.to - row.from, 0);
          onDone({ option: previewing, month, applied: result.applied, skipped: result.skipped.length, total });
          setPreviewing(null);
          setError(null);
        } catch (e) {
          setError(formatError(e));
        }
      });
    const optionLabel = t(`options.${previewing}`);
    return (
      <section aria-label={t("previewLabel", { option: optionLabel })} className="space-y-2">
        <h3 className="text-small font-medium uppercase tracking-wide text-neutral-600">
          {t("previewTitle", { option: optionLabel })}
        </h3>
        <ul className="max-h-64 divide-y divide-neutral-200 overflow-y-auto rounded-sm border border-neutral-200 text-small">
          {plan.rows.map((row) => (
            <li key={row.categoryId} className="flex items-baseline justify-between gap-2 px-2 py-1">
              <span className="min-w-0 truncate text-neutral-800">
                <bdi>{row.name}</bdi>
                {row.hidden && <span className="text-neutral-600"> {t("hidden")}</span>}
                {row.partial && <span className="text-target-underfunded-fg"> · {t("partlyFunded")}</span>}
              </span>
              <span className="whitespace-nowrap tabular-nums text-neutral-600">
                <Amount milliunits={row.from} currency={currency} /> →{" "}
                <span className="text-neutral-800">
                  <Amount milliunits={row.to} currency={currency} />
                </span>
              </span>
            </li>
          ))}
        </ul>
        <p className="flex justify-between text-small font-semibold text-neutral-800">
          <span>{t("total")}</span>
          <Amount milliunits={plan.total} currency={currency} />
        </p>
        {error && (
          <p role="alert" className="text-small text-target-overspent-fg">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setPreviewing(null);
              setError(null);
            }}
            className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
          >
            {tCommon("cancel")}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={confirm}
            className="rounded-sm bg-brand-700 px-3 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? t("assigning") : t("confirm")}
          </button>
        </div>
      </section>
    );
  }

  if (compact) {
    return (
      <AutoAssignChips
        options={AUTO_ASSIGN_OPTIONS.map((option) => {
          const plan = plans.get(option)!;
          return { option, total: plan.total, reason: disabledReason(option, plan, limit, t) };
        })}
        currency={currency}
        onPick={setPreviewing}
      />
    );
  }

  return (
    <section aria-label={t("title")} className="space-y-1">
      <h3 className="text-small font-medium uppercase tracking-wide text-neutral-600">{t("title")}</h3>
      {AUTO_ASSIGN_OPTIONS.map((option) => {
        const plan = plans.get(option)!;
        const reason = disabledReason(option, plan, limit, t);
        return (
          <button
            key={option}
            type="button"
            disabled={reason !== null}
            title={reason ?? undefined}
            onClick={() => setPreviewing(option)}
            className="flex w-full items-baseline justify-between gap-2 rounded-sm px-2 py-1 text-start text-body text-neutral-800 hover:bg-neutral-100 disabled:cursor-default disabled:text-neutral-600 disabled:hover:bg-transparent"
          >
            <span>{t(`options.${option}`)}</span>
            <span className="tabular-nums">
              {reason ?? <Amount milliunits={plan.total} currency={currency} />}
            </span>
          </button>
        );
      })}
    </section>
  );
}

/**
 * The drawer's Auto-Assign (Mint redesign, #292): a chip for each option
 * that can run now, with what it would assign; the options that can't run
 * wait behind "+N more", still disabled and with their reason as a title.
 */
function AutoAssignChips({
  options,
  currency,
  onPick,
}: {
  options: { option: AutoAssignOption; total: number; reason: string | null }[];
  currency: string;
  onPick: (option: AutoAssignOption) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const t = useTranslations("budget.autoAssign");
  const unavailable = options.filter((o) => o.reason !== null).length;
  const shown = showAll ? options : options.filter((o) => o.reason === null);
  return (
    <section aria-label={t("title")}>
      <DrawerFold title={t("title")} startsOpen>
        {shown.length === 0 && <p className="mt-2 text-small text-neutral-600">{t("noneAvailable")}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {shown.map(({ option, total, reason }) => (
            <button
              key={option}
              type="button"
              disabled={reason !== null}
              title={reason ?? undefined}
              onClick={() => onPick(option)}
              className="inline-flex items-baseline gap-1.5 rounded-full border border-neutral-200 bg-neutral-0 px-3 py-1.5 text-small text-neutral-800 hover:border-brand-700 hover:bg-neutral-50 disabled:cursor-default disabled:border-neutral-100 disabled:text-neutral-400 disabled:hover:bg-neutral-0"
            >
              <span>{t(`options.${option}`)}</span>
              <span className={`tabular-nums ${reason === null ? "font-medium text-brand-700" : ""}`}>
                {reason === null && <Amount milliunits={total} currency={currency} />}
              </span>
            </button>
          ))}
          {unavailable > 0 && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className="rounded-full px-2 py-1.5 text-small font-medium text-brand-700 hover:bg-neutral-100"
            >
              {showAll ? t("fewerOptions") : t("moreOptions", { count: unavailable })}
            </button>
          )}
        </div>
      </DrawerFold>
    </section>
  );
}

/**
 * The toast after an Auto-Assign run, with Undo for as long as the page
 * stays open (#219), then a short note on how the Undo went.
 */
export function AutoAssignToasts({
  run,
  currency,
  undoAutoAssign,
  onRunClosed,
}: {
  run: AutoAssignDone | null;
  currency: string;
  undoAutoAssign: AutoAssignAction;
  onRunClosed: () => void;
}) {
  const [undoNote, setUndoNote] = useState<string | null>(null);
  const t = useTranslations("budget.autoAssign");
  const formatError = useFormatError();

  async function undo(done: AutoAssignDone) {
    onRunClosed();
    const formData = new FormData();
    formData.set("option", done.option);
    formData.set("month", done.month);
    formData.set("rows", JSON.stringify(done.applied));
    try {
      const result = await undoAutoAssign(formData);
      setUndoNote(undoMessage(result.applied.length, result.skipped.length, t));
    } catch (e) {
      setUndoNote(t("undoFailed", { reason: formatError(e) }));
    }
  }

  return (
    <>
      {run && (
        <Toast
          message={autoAssignMessage(run, currency, t)}
          actionLabel={run.applied.length > 0 ? t("undo") : undefined}
          onAction={() => void undo(run)}
          onClose={onRunClosed}
        />
      )}
      {undoNote && <Toast message={undoNote} onClose={() => setUndoNote(null)} />}
    </>
  );
}

/** The note after an Undo, e.g. "Undid 3 changes" or, when some had been
 * edited since the run, how many were left as they were. */
export function undoMessage(undone: number, skipped: number, t: AutoAssignT): string {
  return skipped > 0 ? t("undoneWithSkipped", { undone, skipped }) : t("undone", { undone });
}

/** The toast after an Auto-Assign run, e.g. "Assigned $40.00 to 3
 * categories" (#147), noting any rows that had changed and were skipped. */
export function autoAssignMessage(run: AutoAssignDone, currency: string, t: AutoAssignT): string {
  const values = { count: run.applied.length, amount: formatMilliunits(Math.abs(run.total), currency) };
  const done = run.total >= 0 ? t("assignedTo", values) : t("freedFrom", values);
  return run.skipped > 0 ? t("withSkipped", { done, skipped: run.skipped }) : done;
}
