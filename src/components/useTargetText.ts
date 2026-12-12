import { useLocale, useTranslations } from "next-intl";
import { intlLocale, isLocale } from "@/lib/locale";
import type { TargetText } from "@/lib/targetDisplay";

/** The translator and Intl locale that targetDisplay's text helpers take
 * (#199), for the current UI language. */
export function useTargetText(): TargetText {
  const t = useTranslations("budget.target");
  const locale = useLocale();
  return { t, intlLocale: intlLocale(isLocale(locale) ? locale : "en") };
}
