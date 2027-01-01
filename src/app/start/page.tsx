import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { accessibleBudgetWhere } from "@/lib/authorization";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { firstBudgetDefaults, type StartChoice } from "@/lib/firstBudget";
import { isLocale, LOCALE_NAMES, LOCALES } from "@/lib/locale";
import { startFirstBudget } from "./actions";

/** The two ways a first Budget starts (ADR 0038), the wizard preselected. */
const START_CHOICES = ["wizard", "blank"] as const satisfies readonly StartChoice[];

/**
 * Where a User with no accessible Budget lands (#331): one small question,
 * language and currency, filled in from the browser, and how to start
 * (#368, ADR 0038): from a bank statement, or a blank Budget. Anyone who can
 * already reach a Budget goes straight to it, unless the App Admin started
 * them over (#362).
 */
export default async function StartPage() {
  const user = await getCurrentUser();
  const existing = await prisma.budget.findFirst({
    where: { deleted: false, ...accessibleBudgetWhere(user.id) },
    select: { id: true },
  });
  // Someone the App Admin started over answers again (ADR 0037).
  if (existing && !user.startOverAt) redirect("/budget");

  const [t, headerList] = await Promise.all([getTranslations(), headers()]);
  const defaults = firstBudgetDefaults({
    acceptLanguage: headerList.get("accept-language"),
    savedLocale: isLocale(user.locale) ? user.locale : null,
  });

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center p-400">
      <form
        action={startFirstBudget}
        className="flex w-full max-w-sm flex-col gap-300 rounded-lg border border-neutral-200 bg-neutral-0 p-400"
      >
        <div className="flex flex-col gap-100">
          <h1 className="text-h2 text-neutral-800">{t("start.title")}</h1>
          <p className="text-body text-neutral-600">{t("start.intro")}</p>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-small font-medium text-neutral-700">{t("language.label")}</span>
          <select
            name="locale"
            defaultValue={defaults.locale}
            className="rounded-sm border border-neutral-300 bg-neutral-0 px-3 py-2 text-body"
          >
            {LOCALES.map((locale) => (
              <option key={locale} value={locale}>
                {LOCALE_NAMES[locale]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-small font-medium text-neutral-700">{t("start.currency")}</span>
          <select
            name="currency"
            defaultValue={defaults.currency}
            className="rounded-sm border border-neutral-300 bg-neutral-0 px-3 py-2 text-body"
          >
            {CURRENCY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {t(`currencies.${c.code}`)}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="flex flex-col gap-100">
          <legend className="mb-1 text-small font-medium text-neutral-700">{t("start.howLabel")}</legend>
          {START_CHOICES.map((choice) => (
            <label
              key={choice}
              className="flex cursor-pointer gap-200 rounded-lg border border-neutral-300 p-200 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50"
            >
              <input
                type="radio"
                name="start"
                value={choice}
                defaultChecked={choice === "wizard"}
                className="mt-1 accent-brand-700"
              />
              <span className="flex flex-col gap-1">
                <span className="text-body font-medium text-neutral-800">{t(`start.${choice}.title`)}</span>
                <span className="text-small text-neutral-600">{t(`start.${choice}.hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="text-small text-neutral-500">{t("start.changeLater")}</p>
        <button
          type="submit"
          className="rounded-sm bg-brand-700 px-3 py-2 text-body font-medium text-neutral-0 hover:bg-brand-800"
        >
          {t("start.submit")}
        </button>
      </form>
    </main>
  );
}
