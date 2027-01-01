"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import type en from "@/i18n/messages/en.json";
import { Icon } from "@/components/Icon";
import { useServerAction } from "@/components/useServerAction";
import { useEscapeKey } from "@/components/useEscapeKey";
import { BUDGET_TEMPLATES, DEFAULT_TEMPLATE_ID, getBudgetTemplate } from "@/lib/budgetTemplates";
import { localizeTemplateGroups } from "@/lib/budgetTemplateTranslations";
import type { Locale } from "@/lib/locale";

const BLANK_TEMPLATE_ID = "blank";
const GALLERY = BUDGET_TEMPLATES.filter((t) => t.id !== BLANK_TEMPLATE_ID);

/** A template's id, as messages' templates.<id> names and describes it. */
type TemplateId = keyof typeof en.templates;

function categoryCount(groups: readonly { categories: readonly string[] }[]) {
  return groups.reduce((sum, g) => sum + g.categories.length, 0);
}

/**
 * How a new budget starts (#212): a gallery of template tiles (Beginner
 * preselected) with the selected template's groups and categories
 * previewed alongside (in the reader's Locale, which the budget is then
 * seeded in), then "Pick <template>" or "Start Blank" creates
 * the budget. Rendered by BudgetSwitcherList once its form has the name
 * and currency, outside the switcher popover, whose outside-click
 * dismissal would otherwise close it.
 */
export function BudgetTemplateDialog({
  budget,
  createBudget,
  onClose,
}: {
  budget: { name: string; currency: string };
  createBudget: (formData: FormData) => Promise<void>;
  onClose: () => void;
}) {
  const { run, pending, error } = useServerAction(createBudget);
  const t = useTranslations("templateDialog");
  const locale = useLocale() as Locale;

  async function pick(template: string) {
    try {
      await run({ ...budget, template, locale });
      onClose();
    } catch {
      // error is surfaced via `error`, in the footer
    }
  }

  return (
    <TemplateGalleryDialog
      title={t("title", { name: budget.name })}
      pending={pending}
      error={error}
      onPick={pick}
      onBlank={() => pick(BLANK_TEMPLATE_ID)}
      onClose={onClose}
    />
  );
}

/**
 * The template gallery itself: tiles on one side, the selected template's
 * groups and categories on the other, "Pick <template>" and, where the
 * caller offers it, "Start Blank" in the footer. Used to start a new
 * budget (BudgetTemplateDialog) and to fill a blank one (#371).
 */
export function TemplateGalleryDialog({
  title,
  pending,
  error,
  onPick,
  onBlank,
  onClose,
}: {
  title: string;
  pending: boolean;
  error: string | null;
  onPick: (templateId: string) => void;
  onBlank?: () => void;
  onClose: () => void;
}) {
  const [templateId, setTemplateId] = useState(DEFAULT_TEMPLATE_ID);
  const selected = getBudgetTemplate(templateId) ?? GALLERY[0];
  const t = useTranslations("templateDialog");
  const tc = useTranslations("common");
  const tt = useTranslations("templates");
  const templateName = (id: string) => tt(`${id as TemplateId}.name`);
  const selectedName = templateName(selected.id);
  const locale = useLocale() as Locale;
  const selectedGroups = localizeTemplateGroups(selected.groups, locale);

  useEscapeKey(onClose, !pending);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-800/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="budget-template-title"
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-neutral-0 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-300 py-200">
          <h2 id="budget-template-title" className="text-h3 font-semibold text-neutral-800">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            title={tc("close")}
            className="rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50"
          >
            <Icon name="close" label={tc("close")} className="text-h3" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-5">
          <div
            role="radiogroup"
            aria-label={t("templates")}
            className="grid min-h-0 auto-rows-min grid-cols-1 gap-2 overflow-y-auto p-300 sm:grid-cols-2 md:col-span-3"
          >
            {GALLERY.map((template) => {
              const isSelected = template.id === selected.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setTemplateId(template.id)}
                  className={
                    "rounded-md border p-2 text-start focus:outline-hidden focus:ring-1 focus:ring-brand-700 " +
                    (isSelected
                      ? "border-brand-700 bg-brand-700/10"
                      : "border-neutral-200 hover:bg-neutral-50")
                  }
                >
                  <span className="block text-body font-medium text-neutral-800">{templateName(template.id)}</span>
                  <span className="mt-0.5 block text-small text-neutral-600">{tt(`${template.id as TemplateId}.description`)}</span>
                  <span className="mt-1 block text-small text-neutral-500">
                    {t("size", {
                      groups: template.groups.length,
                      categories: categoryCount(template.groups),
                    })}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            role="region"
            aria-label={t("categoriesOf", { name: selectedName })}
            className="min-h-0 overflow-y-auto border-t border-neutral-200 bg-neutral-50 p-300 md:col-span-2 md:border-s md:border-t-0"
          >
            <h3 className="text-body font-semibold text-neutral-800">{selectedName}</h3>
            {selectedGroups.map((group) => (
              <div key={group.name} className="mt-2">
                <p className="text-small font-medium text-neutral-800">{group.name}</p>
                <ul className="ps-2 text-small text-neutral-600">
                  {group.categories.map((category) => (
                    <li key={category}>{category}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 px-300 py-200">
          {error && (
            <p role="alert" className="me-auto text-small text-danger">
              {error}
            </p>
          )}
          {onBlank && (
            <button
              type="button"
              onClick={onBlank}
              disabled={pending}
              className="rounded-sm border border-neutral-200 px-3 py-1.5 text-small font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-50"
            >
              {t("startBlank")}
            </button>
          )}
          <button
            type="button"
            onClick={() => onPick(selected.id)}
            disabled={pending}
            className="rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? t("creating") : t("pick", { name: selectedName })}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
