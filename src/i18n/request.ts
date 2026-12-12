import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/locale";

/**
 * next-intl's per-request config (#199, ADR 0017). The app has no locale
 * segment in its URLs: the Locale comes from the NEXT_LOCALE cookie (set
 * when a User picks a language, and restored from User.locale on sign-in),
 * then the browser's Accept-Language, then English.
 */
export default getRequestConfig(async () => {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  const locale = resolveLocale({
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerList.get("accept-language"),
  });
  return {
    locale,
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
