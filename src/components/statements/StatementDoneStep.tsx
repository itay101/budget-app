"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { OpenedCards } from "./StatementCardsStep";
import { primaryButtonClass, quietButtonClass } from "./styles";

/** After the cards step: what was opened, the bank account first when it was (#370), each a link to its account, and the way on to spending. */
export function StatementDoneStep({ result, onContinue }: { result: OpenedCards; onContinue: () => void }) {
  const t = useTranslations("statements.done");
  return (
    <div className="space-y-200" role="status">
      <p className="text-body text-neutral-800">
        {result.bank ? t("openedWithBank", { count: result.opened.length }) : t("opened", { count: result.opened.length })}
      </p>
      <ul className="space-y-1">
        {[...(result.bank ? [result.bank] : []), ...result.opened].map((a) => (
          <li key={a.id}>
            <Link href={`/accounts/${a.id}`} className="text-body font-medium text-brand-700 hover:underline">
              {a.name}
            </Link>
          </li>
        ))}
      </ul>
      {result.skipped.length > 0 && <p className="text-small text-neutral-600">{t("skipped", { names: result.skipped.join(", ") })}</p>}
      <p className="text-small text-neutral-600">{t("next")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onContinue} className={primaryButtonClass}>
          {t("sortSpending")}
        </button>
        <Link href="/budget" className={quietButtonClass}>
          {t("toBudget")}
        </Link>
      </div>
    </div>
  );
}
