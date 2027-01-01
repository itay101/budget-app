"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { TemplateGalleryDialog } from "@/components/BudgetTemplateDialog";
import { useServerAction } from "@/components/useServerAction";
import type { Locale } from "@/lib/locale";

/**
 * A budget with no categories of its own, as after a blank start (#371,
 * ADR 0038, 0040): in place of the category table's empty line, the way
 * to fill it from the template gallery, or to add a group with the
 * table's own "+ Add".
 */
export function BlankCategoriesPrompt({
  budgetId,
  applyBudgetTemplate,
}: {
  budgetId: string;
  applyBudgetTemplate: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations("budget.blankCategories");
  const router = useRouter();
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const { run, pending, error } = useServerAction(applyBudgetTemplate);

  async function pick(template: string) {
    try {
      await run({ budgetId, template, locale });
      setOpen(false);
      router.refresh();
    } catch {
      // shown via `error`, in the dialog's footer
    }
  }

  return (
    <div className="flex flex-col items-start gap-200 px-200 py-300">
      <div className="space-y-1">
        <p className="text-body font-medium text-neutral-800">{t("title")}</p>
        <p className="text-small text-neutral-600">{t("hint")}</p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-neutral-0 hover:bg-brand-800"
      >
        {t("open")}
      </button>
      {open && (
        <TemplateGalleryDialog
          title={t("dialogTitle")}
          pending={pending}
          error={error}
          onPick={(template) => void pick(template)}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
