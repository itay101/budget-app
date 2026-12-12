# UI language is a per-user Locale, read from a cookie, with no locale in the URL

The app gets a translated UI, starting with Hebrew and English (#199).
Three choices shape everything after:

**The Locale belongs to the User, not the Budget.** It's the reader's
language: an Owner and a Collaborator sharing one Budget can each read it
in their own. It's stored as `User.locale` (nullable; null means "follow
the browser"), a per-user preference like `defaultBudgetId`, so changing
it writes no AuditEntry. A Budget's `currency` stays a Budget setting;
the two are independent (a Hebrew reader can keep a USD budget).

**No locale segment in the URL.** next-intl runs in its "without i18n
routing" mode: `src/i18n/request.ts` resolves each request's Locale from
the `NEXT_LOCALE` cookie, then the browser's `Accept-Language`, then
English (`resolveLocale` in `src/lib/locale.ts`). The app is private and
signed-in, so there are no search engines to serve per-language URLs to,
and every existing link, redirect and e2e path stays as it is.

**The cookie is the fast copy; the User row is the source of truth.**
Picking a language (`setLocale`, `src/app/locale/actions.ts`) writes both.
The sign-in callback copies `User.locale` back into the cookie, so the
choice follows the User to a new device without a database read on every
request. A User with no saved choice gets the cookie cleared instead, so a
language someone else picked on a shared browser doesn't carry over.

## Right to left

The root layout sets `<html lang dir>` from the Locale; Hebrew is `rtl`.
Layout classes are logical (`ms-`/`me-`/`ps-`/`pe-`/`start-`/`end-`/
`text-start`/`text-end`/`border-s`/`rounded-s-`), so they mirror with the
page. Arrows and chevrons that point along the reading direction mirror
in the `Icon` component. Amounts keep their left-to-right isolates (#148).

## Considered options

- **Locale per Budget**: rejected. It would force one language on every
  Collaborator, and a seeded Budget's language is already covered by
  choosing which template to start from.
- **Locale prefix in the URL (`/he/budget`)**: rejected for now. It would
  touch every route, link, redirect, middleware rule and e2e path for no
  gain in a private app. next-intl can add it later if public pages
  appear.
- **Reading `User.locale` on every request**: rejected. It costs a
  Supabase session check and a query on every page, signed-out ones
  included; the cookie gives the same answer.
