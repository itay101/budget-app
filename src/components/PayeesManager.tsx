"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { PayeeRenameRules, type RenameRuleActions } from "@/components/PayeeRenameRules";
import { useServerAction } from "@/components/useServerAction";
import { findPayeeNameClash, isLockedPayeeName } from "@/lib/payeeManagement";
import type { PayeeRow } from "@/lib/payeesView";
import type { RenamePayeeResult } from "@/app/(app)/payees/actions";

export type PayeeActions = RenameRuleActions & {
  renamePayee: (formData: FormData) => Promise<RenamePayeeResult>;
  setPayeeHidden: (formData: FormData) => Promise<void>;
  combinePayees: (formData: FormData) => Promise<void>;
  deletePayee: (formData: FormData) => Promise<void>;
};

type Clash = { from: PayeeRow; into: PayeeRow };

/** What a row needs from the page: the shared state and every handler. */
type RowControls = {
  selected: string[];
  toggle: (id: string) => void;
  renamingId: string | null;
  setRenamingId: (id: string | null) => void;
  confirmDeleteId: string | null;
  setConfirmDeleteId: (id: string | null) => void;
  ruleActions: RenameRuleActions;
  clash: Clash | null;
  setClash: (clash: Clash | null) => void;
  rename: (payee: PayeeRow, name: string) => Promise<void>;
  combine: (keep: PayeeRow, ids: string[]) => Promise<void>;
  setHidden: (payee: PayeeRow, hidden: boolean) => void;
  remove: (payee: PayeeRow) => Promise<void>;
  pending: boolean;
};

/** The actions column keeps one width on every row, so the usage column
 * lines up whether or not a row can be deleted. */
const ROW_GRID =
  "grid grid-cols-[auto_1fr_auto] items-center gap-2 md:grid-cols-[auto_1fr_12rem_minmax(8.5rem,auto)]";
const iconButton =
  "shrink-0 rounded-sm p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50";
const primaryButton =
  "rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-neutral-0 hover:opacity-90 disabled:opacity-50";

/**
 * The Payees page (#274, ADR 0020): search, rename, Combine, hide and
 * delete, and each payee's rename rules (#276, ADR 0021). A rename onto
 * another payee's name turns into an offer to Combine the two. The
 * built-in payees are listed but can't be touched.
 */
export function PayeesManager({
  budgetId,
  payees,
  actions,
}: {
  budgetId: string;
  payees: PayeeRow[];
  actions: PayeeActions;
}) {
  const t = useTranslations("payees");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [clash, setClash] = useState<Clash | null>(null);

  const renameAction = useServerAction(actions.renamePayee);
  const hideAction = useServerAction(actions.setPayeeHidden);
  const combineAction = useServerAction(actions.combinePayees);
  const deleteAction = useServerAction(actions.deletePayee);
  const error = renameAction.error ?? hideAction.error ?? combineAction.error ?? deleteAction.error;

  const byId = new Map(payees.map((payee) => [payee.id, payee]));
  const deselect = (id: string) => setSelected((current) => current.filter((other) => other !== id));

  async function rename(payee: PayeeRow, name: string) {
    const known = knownClash(payees, payee.id, name);
    const result = known ? { clashWith: known } : await renameAction.run({ payeeId: payee.id, name });
    const into = result?.clashWith ? byId.get(result.clashWith.id) : undefined;
    if (into) {
      setClash({ from: payee, into });
      return;
    }
    setRenamingId(null);
  }

  async function combine(keep: PayeeRow, ids: string[]) {
    await combineAction.run({ budgetId, keepPayeeId: keep.id, payeeIds: JSON.stringify(ids) });
    setSelected([]);
    setClash(null);
    setRenamingId(null);
  }

  function setHidden(payee: PayeeRow, hidden: boolean) {
    hideAction.run({ payeeId: payee.id, hidden: String(hidden) }).catch(() => {
      // shown via hideAction.error
    });
    deselect(payee.id);
  }

  async function remove(payee: PayeeRow) {
    await deleteAction.run({ payeeId: payee.id });
    setConfirmDeleteId(null);
    deselect(payee.id);
  }

  const controls: RowControls = {
    selected,
    toggle: (id) => setSelected((current) => toggled(current, id)),
    renamingId,
    setRenamingId: (id) => {
      setRenamingId(id);
      setClash(null);
    },
    confirmDeleteId,
    setConfirmDeleteId,
    ruleActions: actions,
    clash,
    setClash,
    rename,
    combine,
    setHidden,
    remove,
    pending: renameAction.pending || hideAction.pending || combineAction.pending || deleteAction.pending,
  };

  const needle = query.trim().toLowerCase();
  const matching = payees.filter((payee) => payee.name.toLowerCase().includes(needle));
  const shown = matching.filter((payee) => !payee.hidden);
  const hidden = matching.filter((payee) => payee.hidden);
  const selectedPayees = selected.flatMap((id) => byId.get(id) ?? []);

  return (
    <div className="space-y-200">
      <div className="relative w-full max-w-sm">
        <Icon
          name="search"
          className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[20px] text-neutral-500"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("search")}
          aria-label={t("search")}
          className="w-full rounded-full border border-neutral-300 bg-neutral-0 py-1.5 ps-10 pe-3 text-body placeholder:text-neutral-400 focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
      </div>

      {error && <p className="rounded-sm bg-danger/10 px-2 py-1 text-small text-danger">{error}</p>}

      {selectedPayees.length > 0 && (
        <CombinePanel
          payees={selectedPayees}
          onClear={() => setSelected([])}
          onCombine={(keep) => combine(keep, selectedPayees.map((payee) => payee.id))}
          pending={combineAction.pending}
        />
      )}

      <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-0">
        <ListBody payees={payees} shown={shown} hiddenCount={hidden.length} query={query.trim()} controls={controls} />
      </div>

      {hidden.length > 0 && <HiddenSection payees={hidden} open={needle !== ""} controls={controls} />}
    </div>
  );
}

/** The payee a rename would clash with, checked here too so the offer
 * to Combine shows at once; the action checks again. A built-in name is
 * left to the action, which refuses it outright. */
function knownClash(payees: PayeeRow[], payeeId: string, name: string) {
  return isLockedPayeeName(name) ? null : findPayeeNameClash(payees, payeeId, name);
}

function toggled(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
}

function ListBody({
  payees,
  shown,
  hiddenCount,
  query,
  controls,
}: {
  payees: PayeeRow[];
  shown: PayeeRow[];
  hiddenCount: number;
  query: string;
  controls: RowControls;
}) {
  const t = useTranslations("payees");
  if (payees.length === 0) return <p className="px-200 py-300 text-body text-neutral-600">{t("empty")}</p>;
  if (shown.length === 0 && hiddenCount === 0) {
    return <p className="px-200 py-300 text-body text-neutral-600">{t("noMatches", { query })}</p>;
  }
  return (
    <ul aria-label={t("title")}>
      {shown.map((payee) => (
        <PayeeListRow key={payee.id} payee={payee} controls={controls} />
      ))}
    </ul>
  );
}

function HiddenSection({ payees, open, controls }: { payees: PayeeRow[]; open: boolean; controls: RowControls }) {
  const t = useTranslations("payees");
  const heading = t("hiddenHeading", { count: payees.length });
  return (
    <details className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-0" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-2 bg-neutral-100 px-200 py-1.5 text-small font-semibold uppercase tracking-wide text-neutral-600">
        <Icon name="chevron_right" className="transition-transform [details[open]_&]:rotate-90 rtl:[details[open]_&]:-rotate-90" />
        <span>{heading}</span>
      </summary>
      <p className="px-200 py-1 text-small text-neutral-600">{t("hiddenExplainer")}</p>
      <ul aria-label={heading}>
        {payees.map((payee) => (
          <PayeeListRow key={payee.id} payee={payee} controls={controls} />
        ))}
      </ul>
    </details>
  );
}

/** "12 transactions · 1 scheduled · 2 rename rules" */
function useUsage(): (payee: PayeeRow) => string {
  const t = useTranslations("payees");
  return (payee) => {
    const parts = [t("usage", { count: payee.transactionCount })];
    if (payee.scheduledCount > 0) parts.push(t("scheduledUsage", { count: payee.scheduledCount }));
    if (payee.renameRules.length > 0) parts.push(t("rulesCount", { count: payee.renameRules.length }));
    return parts.join(" · ");
  };
}

/** A payee on no transaction and no scheduled one, which may be deleted. */
function isUnused(payee: PayeeRow): boolean {
  return payee.transactionCount + payee.scheduledCount === 0;
}

/** While a row is being renamed, combined, deleted or has its rules open,
 * its controls stay in view rather than waiting for the pointer. */
function isRowBusy(payee: PayeeRow, controls: RowControls, rulesOpen: boolean): boolean {
  return (
    rulesOpen ||
    controls.renamingId === payee.id ||
    controls.confirmDeleteId === payee.id ||
    controls.clash?.from.id === payee.id
  );
}

function PayeeListRow({ payee, controls }: { payee: PayeeRow; controls: RowControls }) {
  const t = useTranslations("payees");
  const usage = useUsage()(payee);
  const renaming = controls.renamingId === payee.id;
  const clash = controls.clash?.from.id === payee.id ? controls.clash : null;
  const [rulesOpen, setRulesOpen] = useState(false);
  const busy = isRowBusy(payee, controls, rulesOpen);
  const usageClass = `text-small ${isUnused(payee) ? "text-neutral-400" : "text-neutral-600"}`;
  return (
    <li
      className={
        "border-b border-neutral-100 px-200 py-2 text-body last:border-b-0 hover:bg-neutral-50 " +
        (busy ? "" : "quiet-row")
      }
    >
      <div className={ROW_GRID}>
        <input
          type="checkbox"
          checked={controls.selected.includes(payee.id)}
          onChange={() => controls.toggle(payee.id)}
          disabled={payee.locked}
          aria-label={t("select", { name: payee.name })}
          className="h-4 w-4 rounded-sm border-neutral-200 text-brand-700 focus:ring-1 focus:ring-brand-700 disabled:invisible"
        />
        {renaming ? <RenameForm payee={payee} controls={controls} /> : <PayeeName payee={payee} />}
        <span className={`hidden md:block ${usageClass}`}>{usage}</span>
        <RowActions
          payee={payee}
          controls={controls}
          hidden={renaming}
          rulesOpen={rulesOpen}
          toggleRules={() => setRulesOpen((open) => !open)}
        />
      </div>
      <p className={`ps-6 md:hidden ${usageClass}`}>{usage}</p>
      {clash && <ClashOffer clash={clash} controls={controls} />}
      {rulesOpen && !payee.locked && (
        <PayeeRenameRules payee={payee} actions={controls.ruleActions} onClose={() => setRulesOpen(false)} />
      )}
    </li>
  );
}

function PayeeName({ payee }: { payee: PayeeRow }) {
  const t = useTranslations("payees");
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="truncate text-neutral-800">
        <bdi>{payee.name}</bdi>
      </span>
      {payee.locked && (
        <span
          title={t("builtInExplainer")}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-sm bg-neutral-100 px-1.5 py-0.5 text-small text-neutral-600"
        >
          <Icon name="lock" /> {t("builtIn")}
        </span>
      )}
    </div>
  );
}

function RenameForm({ payee, controls }: { payee: PayeeRow; controls: RowControls }) {
  const t = useTranslations("payees");
  const tCommon = useTranslations("common");
  const [draft, setDraft] = useState(payee.name);
  const close = () => controls.setRenamingId(null);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = draft.trim();
    if (!name || name === payee.name) {
      close();
      return;
    }
    controls.rename(payee, name).catch(() => {
      // shown above the list
    });
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 items-center gap-1">
      <input
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          controls.setClash(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        autoFocus
        aria-label={t("nameLabel")}
        className="min-w-0 flex-1 rounded-sm border border-neutral-200 px-2 py-1 text-small focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
      />
      <button type="submit" disabled={controls.pending} title={tCommon("save")} className={iconButton}>
        <Icon name="check" label={tCommon("save")} />
      </button>
      <button type="button" onClick={close} title={tCommon("cancel")} className={iconButton}>
        <Icon name="close" label={tCommon("cancel")} />
      </button>
    </form>
  );
}

function RowActions({
  payee,
  controls,
  hidden,
  rulesOpen,
  toggleRules,
}: {
  payee: PayeeRow;
  controls: RowControls;
  hidden: boolean;
  /** Whether the payee's rename rules are open under its row (#276). */
  rulesOpen: boolean;
  toggleRules: () => void;
}) {
  const t = useTranslations("payees");
  const tCommon = useTranslations("common");
  if (payee.locked || hidden) return <span />;

  if (controls.confirmDeleteId === payee.id) {
    return (
      <div className="flex items-center justify-end gap-0.5">
        <button
          type="button"
          onClick={() => controls.remove(payee).catch(() => {})}
          disabled={controls.pending}
          className="rounded-sm bg-danger px-2 py-1 text-small font-medium text-neutral-0 hover:opacity-90 disabled:opacity-50"
        >
          {payee.renameRules.length > 0
            ? t("deleteConfirmWithRules", { name: payee.name, count: payee.renameRules.length })
            : t("deleteConfirm", { name: payee.name })}
        </button>
        <button type="button" onClick={() => controls.setConfirmDeleteId(null)} title={tCommon("cancel")} className={iconButton}>
          <Icon name="close" label={tCommon("cancel")} />
        </button>
      </div>
    );
  }

  const unused = isUnused(payee);
  const hideLabel = payee.hidden ? t("unhide") : t("hide");
  return (
    <div className="row-actions flex items-center justify-end gap-0.5">
      <button type="button" onClick={() => controls.setRenamingId(payee.id)} title={t("rename")} className={iconButton}>
        <Icon name="edit" label={t("rename")} />
      </button>
      <button
        type="button"
        onClick={() => controls.setHidden(payee, !payee.hidden)}
        disabled={controls.pending}
        title={hideLabel}
        className={iconButton}
      >
        <Icon name={payee.hidden ? "visibility" : "visibility_off"} label={hideLabel} />
      </button>
      <button
        type="button"
        onClick={toggleRules}
        aria-expanded={rulesOpen}
        title={t("rules")}
        className={iconButton}
      >
        <Icon name="rule" label={t("rules")} />
      </button>
      {unused && (
        <button type="button" onClick={() => controls.setConfirmDeleteId(payee.id)} title={t("delete")} className={iconButton}>
          <Icon name="delete" label={t("delete")} />
        </button>
      )}
    </div>
  );
}

function ClashOffer({ clash, controls }: { clash: Clash; controls: RowControls }) {
  const t = useTranslations("payees");
  const tCommon = useTranslations("common");
  return (
    <div role="alert" className="mt-1 rounded-sm bg-warning/10 px-2 py-1.5 text-small text-neutral-800">
      <p className="font-medium">{t("clashHeading", { name: clash.into.name })}</p>
      <p>{t("clashExplainer", { from: clash.from.name, into: clash.into.name })}</p>
      <div className="mt-1 flex gap-2">
        <button
          type="button"
          onClick={() => controls.combine(clash.into, [clash.from.id, clash.into.id]).catch(() => {})}
          disabled={controls.pending || clash.into.locked}
          className={primaryButton}
        >
          {t("combineThese")}
        </button>
        <button type="button" onClick={() => controls.setClash(null)} className="rounded-sm px-2 py-1 text-neutral-600 hover:bg-neutral-100">
          {tCommon("cancel")}
        </button>
      </div>
    </div>
  );
}

function CombinePanel({
  payees,
  onClear,
  onCombine,
  pending,
}: {
  payees: PayeeRow[];
  onClear: () => void;
  onCombine: (keep: PayeeRow) => Promise<void>;
  pending: boolean;
}) {
  const t = useTranslations("payees");
  const usage = useUsage();
  const [keepId, setKeepId] = useState<string | null>(null);
  const keep = payees.find((payee) => payee.id === keepId) ?? mostUsed(payees);

  return (
    <section aria-label={t("combine")} className="rounded-lg border border-brand-700/30 bg-brand-700/5 px-200 py-2 text-body">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-neutral-800">{t("selectedCount", { count: payees.length })}</span>
        <button type="button" onClick={onClear} className="text-small text-brand-700 hover:underline">
          {t("clearSelection")}
        </button>
      </div>
      {payees.length < 2 ? (
        <p className="text-small text-neutral-600">{t("selectMore")}</p>
      ) : (
        <fieldset className="mt-1 space-y-1">
          <legend className="text-small text-neutral-600">{t("combineHeading")}</legend>
          {payees.map((payee) => (
            <label key={payee.id} className="flex items-center gap-2 text-small text-neutral-800">
              <input
                type="radio"
                name="keepPayee"
                checked={keep.id === payee.id}
                onChange={() => setKeepId(payee.id)}
                className="h-4 w-4 border-neutral-200 text-brand-700 focus:ring-1 focus:ring-brand-700"
              />
              <bdi>{payee.name}</bdi>
              <span className="text-neutral-600">({usage(payee)})</span>
            </label>
          ))}
          <p className="text-small text-neutral-600">{t("combineExplainer")}</p>
          <button type="button" onClick={() => onCombine(keep).catch(() => {})} disabled={pending} className={primaryButton}>
            {t("combineInto", { name: keep.name })}
          </button>
        </fieldset>
      )}
    </section>
  );
}

/** The default payee to keep: the one most rows use, so the fewest move. */
function mostUsed(payees: PayeeRow[]): PayeeRow {
  const uses = (payee: PayeeRow) => payee.transactionCount + payee.scheduledCount;
  return payees.reduce((best, payee) => (uses(payee) > uses(best) ? payee : best));
}
