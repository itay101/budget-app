"use client";

import { useLocale } from "next-intl";
import { intlLocale, isLocale } from "@/lib/locale";

/** The active UI language as an Intl locale ("en-US", "he-IL") for dates. */
export function useIntlLocale(): string {
  const locale = useLocale();
  return intlLocale(isLocale(locale) ? locale : "en");
}
