"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { useServerAction } from "@/components/useServerAction";
import { RENAME_RULE_KINDS, RENAME_RULE_TEXT_MAX, type RenameRuleKind } from "@/lib/payeeRenameRules";
import type { PayeeRow, RenameRuleRow } from "@/lib/payeesView";

export type RenameRuleActions = {
  addPayeeRenameRule: (formData: FormData) => Promise<void>;
  updatePayeeRenameRule: (formData: FormData) => Promise<void>;
  deletePayeeRenameRule: (formData: FormData) => Promise<void>;
};

const iconButton =
  "shrink-0 rounded-sm p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50";
const field =
  "rounded-sm border border-neutral-200 bg-neutral-0 px-2 py-1 text-small focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

/**
 * One payee's Payee Rename Rules (#276, ADR 0021), opened under its row on
 * the Payees page: list, add, edit and remove. A rule only picks the payee
 * of rows later File Imports create.
 */
export function PayeeRenameRules({
  payee,
  actions,
  onClose,
}: {
  payee: PayeeRow;
  actions: RenameRuleActions;
  onClose: () => void;
}) {
  const t = useTranslations("payees");
  const tCommon = useTranslations("common");
  const add = useServerAction(actions.addPayeeRenameRule);
  const update = useServerAction(actions.updatePayeeRenameRule);
  const remove = useServerAction(actions.deletePayeeRenameRule);
  const [editingId, setEditingId] = useState<string | null>(null);
  const error = add.error ?? update.error ?? remove.error;
  const pending = add.pending || update.pending || remove.pending;
  const heading = t("rulesHeading", { name: payee.name });

  return (
    <section aria-label={heading} className="mt-1 space-y-1 rounded-sm border border-neutral-200 bg-neutral-50 px-2 py-1.5 text-small">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-neutral-800">
          <bdi>{heading}</bdi>
        </p>
        <button type="button" onClick={onClose} className="rounded-sm px-2 py-0.5 text-brand-700 hover:bg-neutral-100">
          {t("closeRules")}
        </button>
      </div>
      <p className="text-neutral-600">{t("rulesExplainer", { name: payee.name })}</p>
      {error && <p className="rounded-sm bg-danger/10 px-2 py-1 text-danger">{error}</p>}

      {payee.renameRules.length === 0 ? (
        <p className="text-neutral-600">{t("rulesEmpty")}</p>
      ) : (
        <ul aria-label={t("rules")} className="space-y-0.5">
          {payee.renameRules.map((rule) =>
            editingId === rule.id ? (
              <li key={rule.id}>
                <RuleForm
                  initial={rule}
                  submitLabel={tCommon("save")}
                  pending={pending}
                  onSubmit={async (kind, text) => {
                    await update.run({ ruleId: rule.id, kind, text });
                    setEditingId(null);
                  }}
                  onCancel={() => setEditingId(null)}
                />
              </li>
            ) : (
              <RuleItem
                key={rule.id}
                rule={rule}
                pending={pending}
                onEdit={() => setEditingId(rule.id)}
                onRemove={() => remove.run({ ruleId: rule.id }).catch(() => {})}
              />
            ),
          )}
        </ul>
      )}

      <RuleForm
        submitLabel={t("addRule")}
        pending={pending}
        onSubmit={(kind, text) => add.run({ payeeId: payee.id, kind, text })}
        clearOnSubmit
      />
    </section>
  );
}

function RuleItem({
  rule,
  pending,
  onEdit,
  onRemove,
}: {
  rule: RenameRuleRow;
  pending: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("payees");
  return (
    <li className="flex items-center gap-1">
      <span className="min-w-0 flex-1 truncate text-neutral-800">
        {t(`ruleKinds.${rule.kind}`)} “<bdi>{rule.text}</bdi>”
      </span>
      <button type="button" onClick={onEdit} disabled={pending} title={t("editRule")} className={iconButton}>
        <Icon name="edit" label={t("editRule")} />
      </button>
      <button type="button" onClick={onRemove} disabled={pending} title={t("removeRule")} className={iconButton}>
        <Icon name="delete" label={t("removeRule")} />
      </button>
    </li>
  );
}

/** The kind and text of a rule, for adding one or editing one in place. */
function RuleForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
  clearOnSubmit = false,
}: {
  initial?: RenameRuleRow;
  submitLabel: string;
  pending: boolean;
  onSubmit: (kind: RenameRuleKind, text: string) => Promise<void>;
  onCancel?: () => void;
  clearOnSubmit?: boolean;
}) {
  const t = useTranslations("payees");
  const tCommon = useTranslations("common");
  const [kind, setKind] = useState<RenameRuleKind>(initial?.kind ?? "CONTAINS");
  const [text, setText] = useState(initial?.text ?? "");

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSubmit(kind, trimmed)
      .then(() => {
        if (clearOnSubmit) setText("");
      })
      .catch(() => {
        // shown above the rules
      });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-1">
      <select
        value={kind}
        onChange={(e) => setKind(e.target.value as RenameRuleKind)}
        aria-label={t("ruleKindLabel")}
        className={field}
      >
        {RENAME_RULE_KINDS.map((option) => (
          <option key={option} value={option}>
            {t(`ruleKinds.${option}`)}
          </option>
        ))}
      </select>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel?.();
        }}
        maxLength={RENAME_RULE_TEXT_MAX}
        aria-label={t("ruleTextLabel")}
        placeholder={t("ruleTextLabel")}
        className={`${field} min-w-0 flex-1`}
      />
      <button
        type="submit"
        disabled={pending || !text.trim()}
        className="rounded-sm bg-brand-700 px-2 py-1 font-medium text-neutral-0 hover:opacity-90 disabled:opacity-50"
      >
        {submitLabel}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel} title={tCommon("cancel")} className={iconButton}>
          <Icon name="close" label={tCommon("cancel")} />
        </button>
      )}
    </form>
  );
}
