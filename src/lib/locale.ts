/**
 * The app's UI languages (#199). A Locale is chosen per User, not per
 * Budget (ADR 0016): it's the reader's language, so two people sharing a
 * Budget can each read it in their own. A User who never picked one gets
 * their browser's language when it's supported, and English otherwise.
 *
 * Pure helpers only — no next-intl or Next.js imports — so they unit-test
 * under Jest and are safe to call from middleware, server code and client
 * components alike.
 */

export const LOCALES = ["en", "he"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Cookie holding the active Locale, so every request (signed in or out)
 * can pick it up without a database read. The User row is the source of
 * truth; the sign-in callback copies it back into this cookie on a new
 * device. */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** Options for writing LOCALE_COOKIE: site-wide, kept for a year. */
export const LOCALE_COOKIE_OPTIONS = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax",
} as const;

/** Each Locale's own name for itself, for the language picker. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  he: "עברית",
};

const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(["he"]);

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** The `dir` attribute for a Locale's pages. */
export function localeDirection(locale: Locale): "ltr" | "rtl" {
  return RTL_LOCALES.has(locale) ? "rtl" : "ltr";
}

/** The BCP 47 tag to hand Intl formatters for a Locale. "en" keeps the
 * exact "en-US" formatting the app has always used. */
export function intlLocale(locale: Locale): string {
  return locale === "he" ? "he-IL" : "en-US";
}

/**
 * The first supported Locale in an `Accept-Language` header, honoring
 * q-weights; region subtags are ignored ("he-IL" → "he"), and the legacy
 * "iw" tag counts as Hebrew. Null when nothing in the header is supported.
 */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranked = header
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params
        .map((p) => p.trim())
        .find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), weight: Number.isFinite(weight) ? weight : 0, index };
    })
    .filter((entry) => entry.tag && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);

  for (const { tag } of ranked) {
    const primary = tag.split("-")[0];
    const normalized = primary === "iw" ? "he" : primary;
    if (isLocale(normalized)) return normalized;
  }
  return null;
}

/**
 * Which Locale a request renders in: the saved choice (cookie) when it's
 * still a supported one, else the browser's language, else English.
 */
export function resolveLocale({
  cookie,
  acceptLanguage,
}: {
  cookie?: string | null;
  acceptLanguage?: string | null;
}): Locale {
  if (isLocale(cookie)) return cookie;
  return localeFromAcceptLanguage(acceptLanguage) ?? DEFAULT_LOCALE;
}
