"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { findStatementCards, isAccountNameTaken, statementMonthCount, type StatementRow } from "@/lib/statementCards";
import { cardsReadyToOpen, initialCardDrafts, statementSpan, type CardDraft } from "@/lib/statementReading";
import { suggestedBankName, type StatementAccount } from "@/lib/statementBank";
import { formatMilliunits } from "@/lib/money";
import { Icon } from "@/components/Icon";
import { MoneyInput } from "@/components/MoneyInput";
import { useServerAction } from "@/components/useServerAction";
import { ASKED_MONTHS, inputClass, primaryButtonClass, quietButtonClass } from "./styles";
import { monthLabel } from "./format";

export type OpenedCards = {
  /** The bank account, when it was opened with the cards (#370). */
  bank?: { id: string; name: string } | null;
  opened: { id: string; name: string }[];
  skipped: string[];
};

/** The bank account the statement is from, as the cards step edits it (#370). */
type BankDraft = { included: boolean; name: string; balance: string };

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
 * The bank account the statement is from (#370, ADR 0038): ticked when
 * the Budget has no account yet, so the wizard opens it with the cards;
 * today's balance is typed in, since the statement isn't kept (ADR 0028).
 */
function BankRow({
  bank,
  taken,
  currency,
  onChange,
}: {
  bank: BankDraft;
  taken: boolean;
  currency: string;
  onChange: (change: Partial<BankDraft>) => void;
}) {
  const t = useTranslations("statements.cards.bank");
  return (
    <div data-testid="statement-bank" className="flex flex-wrap items-start gap-2 rounded-lg border border-brand-100 bg-brand-50 p-200">
      <input
        type="checkbox"
        checked={bank.included && !taken}
        disabled={taken}
        onChange={(e) => onChange({ included: e.target.checked })}
        aria-label={t("include")}
        className="mt-2"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-small font-medium text-neutral-700">{t("title")}</p>
        <input
          value={bank.name}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label={t("name")}
          className={inputClass}
        />
        {taken && <p className="text-small text-neutral-600">{t("alreadyOpen")}</p>}
      </div>
      {!taken && (
        <label className="block w-40 max-w-full">
          <span className="mb-1 block text-small text-neutral-600">{t("balance")}</span>
          <MoneyInput
            currency={currency}
            value={bank.balance}
            onChange={(e) => onChange({ balance: e.target.value })}
            placeholder="0"
            className={inputClass}
          />
        </label>
      )}
    </div>
  );
}

/** The cards step's buttons: back, skip, and open what's ticked (the bank account too, #370). */
function CardsActions({
  cardCount,
  openBank,
  pending,
  onBack,
  onSkip,
  onOpen,
}: {
  cardCount: number;
  openBank: boolean;
  pending: boolean;
  onBack: () => void;
  onSkip: () => void;
  onOpen: () => void;
}) {
  const t = useTranslations("statements");
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" onClick={onBack} className={quietButtonClass}>
        {t("chooseAnother")}
      </button>
      <button type="button" onClick={onSkip} className={quietButtonClass}>
        {t(openBank ? "cards.skipAll" : "cards.skip")}
      </button>
      <button type="button" disabled={(cardCount === 0 && !openBank) || pending} onClick={onOpen} className={primaryButtonClass}>
        {openBank ? t("cards.openWithBank", { count: cardCount }) : t("cards.open", { count: cardCount })}
      </button>
    </div>
  );
}

/**
 * Step 2: the cards the statement paid. The user ticks, renames, adds and
 * says what each owes today; opening them is add only (#336). Above them,
 * the bank account itself, opened in the same press (#370).
 */
export function StatementCardsStep({
  budgetId,
  rows,
  account,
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
  /** What the bank statement says about its own account: the bank and its number (#381). */
  account: StatementAccount;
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
  const [bank, setBank] = useState<BankDraft>(() => ({
    included: accountNames.length === 0,
    name: suggestedBankName(account, locale, t("cards.bank.defaultName")),
    balance: "",
  }));
  const nextKey = useRef(0);
  const openAction = useServerAction(openStatementCards);
  const toOpen = cardsReadyToOpen(cards, accountNames);
  const bankTaken = isAccountNameTaken(bank.name, accountNames);
  const openBank = bank.included && !bankTaken && bank.name.trim() !== "";

  const update = (key: string, change: Partial<CardDraft>) =>
    setCards((current) => current.map((c) => (c.key === key ? { ...c, ...change } : c)));
  const addCard = () =>
    setCards((current) => [
      ...current,
      { key: `added:${nextKey.current++}`, found: null, included: true, name: "", owed: "" },
    ]);

  async function handleOpen() {
    const bankField = openBank ? JSON.stringify({ name: bank.name.trim(), balance: Number(bank.balance) || 0 }) : "";
    const result = await openAction
      .run({ budgetId, cards: JSON.stringify(toOpen), bank: bankField })
      .catch(() => undefined); // shown via openAction.error
    if (result) onOpened(result, cards);
  }

  return (
    <div className="space-y-200">
      <ReadSummary rows={rows} locale={locale} />
      <BankRow bank={bank} taken={bankTaken} currency={currency} onChange={(change) => setBank((b) => ({ ...b, ...change }))} />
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
      <CardsActions
        cardCount={toOpen.length}
        openBank={openBank}
        pending={openAction.pending}
        onBack={onBack}
        onSkip={() => onSkip(cards)}
        onOpen={() => void handleOpen()}
      />
    </div>
  );
}
