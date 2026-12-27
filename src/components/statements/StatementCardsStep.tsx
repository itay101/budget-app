"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { findStatementCards, isAccountNameTaken, statementMonthCount, type StatementRow } from "@/lib/statementCards";
import { cardsReadyToOpen, initialCardDrafts, statementSpan, type CardDraft } from "@/lib/statementReading";
import { formatMilliunits } from "@/lib/money";
import { Icon } from "@/components/Icon";
import { MoneyInput } from "@/components/MoneyInput";
import { useServerAction } from "@/components/useServerAction";
import { ASKED_MONTHS, inputClass, primaryButtonClass, quietButtonClass } from "./styles";

export type OpenedCards = { opened: { id: string; name: string }[]; skipped: string[] };

function monthLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** What was read: how many rows, which months, and a note when it's fewer than asked. */
function ReadSummary({ rows, locale }: { rows: StatementRow[]; locale: string }) {
  const t = useTranslations("statements.cards");
  const span = statementSpan(rows);
  const months = statementMonthCount(rows);
  if (!span) return null;
  return (
    <p className="text-small text-neutral-600">
      {t("read", { rows: rows.length, from: monthLabel(span.first, locale), to: monthLabel(span.last, locale) })}
      {months < ASKED_MONTHS && <> {t("fewMonths", { months, asked: ASKED_MONTHS })}</>}
    </p>
  );
}

/** One card: tick, name, what the statement shows of it, and what it owes today. */
function CardRow({
  card,
  taken,
  currency,
  onChange,
}: {
  card: CardDraft;
  taken: boolean;
  currency: string;
  onChange: (change: Partial<CardDraft>) => void;
}) {
  const t = useTranslations("statements.cards");
  return (
    <li data-testid="statement-card" className="flex flex-wrap items-start gap-2 rounded-lg border border-neutral-200 p-200">
      <input
        type="checkbox"
        checked={card.included && !taken}
        disabled={taken}
        onChange={(e) => onChange({ included: e.target.checked })}
        aria-label={t("include", { name: card.name || t("newCard") })}
        className="mt-2"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <input
          value={card.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder={t("namePlaceholder")}
          aria-label={t("name")}
          className={inputClass}
        />
        {card.found && (
          <p className="text-small text-neutral-600">
            {t("seen", { charges: card.found.charges, average: formatMilliunits(card.found.monthlyAverage, currency) })}
          </p>
        )}
        {taken && <p className="text-small text-neutral-600">{t("alreadyOpen")}</p>}
      </div>
      {!taken && (
        <label className="block w-40 max-w-full">
          <span className="mb-1 block text-small text-neutral-600">{t("owed")}</span>
          <MoneyInput
            currency={currency}
            min={0}
            value={card.owed}
            onChange={(e) => onChange({ owed: e.target.value })}
            placeholder="0"
            className={inputClass}
          />
        </label>
      )}
    </li>
  );
}

/**
 * Step 2: the cards the statement paid. The user ticks, renames, adds and
 * says what each owes today; opening them is add only (#336).
 */
export function StatementCardsStep({
  budgetId,
  rows,
  locale,
  currency,
  accountNames,
  openStatementCards,
  onOpened,
  onSkip,
  onBack,
}: {
  budgetId: string;
  rows: StatementRow[];
  locale: string;
  currency: string;
  accountNames: string[];
  openStatementCards: (formData: FormData) => Promise<OpenedCards>;
  onOpened: (result: OpenedCards, cards: CardDraft[]) => void;
  onSkip: (cards: CardDraft[]) => void;
  onBack: () => void;
}) {
  const t = useTranslations("statements");
  const [cards, setCards] = useState<CardDraft[]>(() =>
    initialCardDrafts(findStatementCards(rows), locale, accountNames),
  );
  const nextKey = useRef(0);
  const openAction = useServerAction(openStatementCards);
  const toOpen = cardsReadyToOpen(cards, accountNames);

  const update = (key: string, change: Partial<CardDraft>) =>
    setCards((current) => current.map((c) => (c.key === key ? { ...c, ...change } : c)));
  const addCard = () =>
    setCards((current) => [
      ...current,
      { key: `added:${nextKey.current++}`, found: null, included: true, name: "", owed: "" },
    ]);

  async function handleOpen() {
    const result = await openAction
      .run({ budgetId, cards: JSON.stringify(toOpen) })
      .catch(() => undefined); // shown via openAction.error
    if (result) onOpened(result, cards);
  }

  return (
    <div className="space-y-200">
      <ReadSummary rows={rows} locale={locale} />
      <p className="text-body text-neutral-800">
        {cards.some((c) => c.found) ? t("cards.intro") : t("cards.noneFound")}
      </p>
      <ul className="space-y-2">
        {cards.map((card) => (
          <CardRow
            key={card.key}
            card={card}
            taken={isAccountNameTaken(card.name, accountNames)}
            currency={currency}
            onChange={(change) => update(card.key, change)}
          />
        ))}
      </ul>
      <button type="button" onClick={addCard} className="flex items-center gap-1 text-small font-medium text-brand-700 hover:underline">
        <Icon name="add" /> {t("cards.add")}
      </button>
      <p className="text-small text-neutral-600">{t("cards.owedHelp")}</p>
      {openAction.error && <p className="text-small text-danger">{openAction.error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onBack} className={quietButtonClass}>
          {t("chooseAnother")}
        </button>
        <button type="button" onClick={() => onSkip(cards)} className={quietButtonClass}>
          {t("cards.skip")}
        </button>
        <button
          type="button"
          disabled={toOpen.length === 0 || openAction.pending}
          onClick={() => void handleOpen()}
          className={primaryButtonClass}
        >
          {t("cards.open", { count: toOpen.length })}
        </button>
      </div>
    </div>
  );
}
