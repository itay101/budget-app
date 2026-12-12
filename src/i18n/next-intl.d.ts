import type messages from "./messages/en.json";
import type { Locale } from "@/lib/locale";

// Types every useTranslations/getTranslations key against the English
// messages, so a missing or misspelled key fails typecheck.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
