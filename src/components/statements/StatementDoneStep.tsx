"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { OpenedCards } from "./StatementCardsStep";
import { primaryButtonClass } from "./styles";

/** Step 3: what was opened, each a link to its account. */
export function StatementDoneStep({ result }: { result: OpenedCards }) {
  const t = useTranslations("statements.done");
  return (
    <div className="space-y-200" role="status">
      <p className="text-body text-neutral-800">{t("opened", { count: result.opened.length })}</p>
      <ul className="space-y-1">
        {result.opened.map((a) => (
          <li key={a.id}>
            <Link href={`/accounts/${a.id}`} className="text-body font-medium text-brand-700 hover:underline">
              {a.name}
            </Link>
          </li>
        ))}
      </ul>
      {result.skipped.length > 0 && <p className="text-small text-neutral-600">{t("skipped", { names: result.skipped.join(", ") })}</p>}
      <p className="text-small text-neutral-600">{t("next")}</p>
      <Link href="/budget" className={"inline-block " + primaryButtonClass}>
        {t("toBudget")}
      </Link>
    </div>
  );
}
