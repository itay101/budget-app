"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LOCALES, LOCALE_NAMES } from "@/lib/locale";

/**
 * The sidebar's language picker (#199). Picking a language saves it on
 * the User and reloads the page in that language right away; each
 * language is listed in its own name, so it stays findable whichever one
 * is showing.
 */
export function LanguagePicker({ setLocale }: { setLocale: (formData: FormData) => Promise<void> }) {
  const t = useTranslations("language");
  const locale = useLocale();
  const [isPending, startTransition] = useTransition();

  return (
    <label className="flex items-center justify-between gap-2 px-3 py-1.5 text-small text-neutral-600">
      <span>{t("label")}</span>
      <select
        name="locale"
        value={locale}
        disabled={isPending}
        onChange={(event) => {
          const formData = new FormData();
          formData.set("locale", event.target.value);
          startTransition(() => setLocale(formData));
        }}
        className="rounded-sm border border-neutral-300 bg-neutral-0 px-2 py-1 text-small text-neutral-800 disabled:opacity-60"
      >
        {LOCALES.map((code) => (
          <option key={code} value={code} lang={code}>
            {LOCALE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
}
