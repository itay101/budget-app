"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { StatementRow } from "@/lib/statementCards";
import { cardsForSpending, type CardDraft } from "@/lib/statementReading";
import type { CardForSpending } from "@/lib/statementSpending";
import { StatementSteps, type StepName } from "./StatementSteps";
import { StatementFileReader, type DetectColumns } from "./StatementFileReader";
import { StatementCardsStep, type OpenedCards } from "./StatementCardsStep";
import { StatementDoneStep } from "./StatementDoneStep";
import { StatementCardFilesStep } from "./StatementCardFilesStep";
import { StatementSpendingStep, type SortPayees } from "./StatementSpendingStep";
import { ASKED_MONTHS } from "./styles";

type Card = { key: string; name: string };

type Stage =
  | { step: "bank" }
  | { step: "cards"; bankRows: StatementRow[] }
  | { step: "opened"; bankRows: StatementRow[]; result: OpenedCards; cards: Card[] }
  | { step: "cardFiles"; bankRows: StatementRow[]; cards: Card[] }
  | { step: "spending"; bankRows: StatementRow[]; cards: CardForSpending[]; cardRows: StatementRow[] };

const STEP_STRIP: Record<Stage["step"], StepName> = {
  bank: "upload",
  cards: "cards",
  opened: "cards",
  cardFiles: "spending",
  spending: "spending",
};

/**
 * The Statement Tool (#342, #343, plan #336): the bank account's statement,
 * the cards it paid (opened add only), each card's own statement if the
 * user has it, then spending sorted into groups. Every file is read here in
 * the browser and never kept (docs/adr/0028); only column detection's masked
 * sample and the payee names for sorting leave it (docs/adr/0029).
 */
export function StatementTool({
  budgetId,
  currency,
  locale,
  accountNames,
  columnDetection,
  detectStatementColumns,
  openStatementCards,
  sortStatementPayees,
}: {
  budgetId: string;
  currency: string;
  locale: string;
  accountNames: string[];
  columnDetection: boolean;
  detectStatementColumns: DetectColumns;
  openStatementCards: (formData: FormData) => Promise<OpenedCards>;
  sortStatementPayees: SortPayees;
}) {
  const t = useTranslations("statements");
  const [stage, setStage] = useState<Stage>({ step: "bank" });

  // With no cards to ask about, the card statements step is skipped.
  function toCardFiles(bankRows: StatementRow[], cards: Card[]) {
    if (cards.length > 0) setStage({ step: "cardFiles", bankRows, cards });
    else setStage({ step: "spending", bankRows, cards: [], cardRows: [] });
  }

  const withCards = (drafts: CardDraft[]) => cardsForSpending(drafts, accountNames);

  return (
    <div className="max-w-2xl space-y-300 rounded-lg border border-neutral-200 bg-neutral-0 p-300">
      <StatementSteps current={STEP_STRIP[stage.step]} />
      {stage.step === "bank" && (
        <StatementFileReader
          budgetId={budgetId}
          intro={t("upload.intro", { months: ASKED_MONTHS })}
          fileLabel={t("upload.fileLabel")}
          continueLabel={t("mapping.continue")}
          columnDetection={columnDetection}
          detectStatementColumns={detectStatementColumns}
          onRows={(bankRows) => setStage({ step: "cards", bankRows })}
        />
      )}
      {stage.step === "cards" && (
        <StatementCardsStep
          budgetId={budgetId}
          rows={stage.bankRows}
          locale={locale}
          currency={currency}
          accountNames={accountNames}
          openStatementCards={openStatementCards}
          onOpened={(result, drafts) =>
            setStage({ step: "opened", bankRows: stage.bankRows, result, cards: withCards(drafts) })
          }
          onSkip={(drafts) => toCardFiles(stage.bankRows, withCards(drafts))}
          onBack={() => setStage({ step: "bank" })}
        />
      )}
      {stage.step === "opened" && (
        <StatementDoneStep result={stage.result} onContinue={() => toCardFiles(stage.bankRows, stage.cards)} />
      )}
      {stage.step === "cardFiles" && (
        <StatementCardFilesStep
          budgetId={budgetId}
          cards={stage.cards}
          columnDetection={columnDetection}
          detectStatementColumns={detectStatementColumns}
          onContinue={(cards, cardRows) => setStage({ step: "spending", bankRows: stage.bankRows, cards, cardRows })}
        />
      )}
      {stage.step === "spending" && (
        <StatementSpendingStep
          budgetId={budgetId}
          bankRows={stage.bankRows}
          cards={stage.cards}
          cardRows={stage.cardRows}
          currency={currency}
          aiSorting={columnDetection}
          sortStatementPayees={sortStatementPayees}
        />
      )}
    </div>
  );
}
