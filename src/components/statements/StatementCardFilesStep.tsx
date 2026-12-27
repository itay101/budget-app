"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { StatementRow } from "@/lib/statementCards";
import type { CardForSpending } from "@/lib/statementSpending";
import { StatementFileReader, type DetectColumns } from "./StatementFileReader";
import { primaryButtonClass, quietButtonClass } from "./styles";

type CardFile = { fileName: string; rows: StatementRow[] };

/** One card: whether its statement was added, and the way to add or drop it. */
function CardFileRow({
  name,
  file,
  onAdd,
  onRemove,
}: {
  name: string;
  file: CardFile | undefined;
  onAdd: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("statements.cardFiles");
  return (
    <li data-testid="card-file" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 p-200">
      <div className="min-w-0">
        <p className="text-body font-medium text-neutral-800">{name}</p>
        <p className="text-small text-neutral-600">
          {file ? t("read", { rows: file.rows.length, file: file.fileName }) : t("none")}
        </p>
      </div>
      <button type="button" onClick={file ? onRemove : onAdd} className={quietButtonClass}>
        {file ? t("remove") : t("add")}
      </button>
    </li>
  );
}

/**
 * Optional, per card (#336): each card's own statement, so its purchases
 * are sorted instead of its one monthly charge. A card left without one is
 * counted as that monthly total.
 */
export function StatementCardFilesStep({
  budgetId,
  cards,
  columnDetection,
  detectStatementColumns,
  onContinue,
}: {
  budgetId: string;
  cards: { key: string; name: string }[];
  columnDetection: boolean;
  detectStatementColumns: DetectColumns;
  onContinue: (cards: CardForSpending[], cardRows: StatementRow[]) => void;
}) {
  const t = useTranslations("statements.cardFiles");
  const [files, setFiles] = useState<Record<string, CardFile>>({});
  const [adding, setAdding] = useState<string | null>(null);
  const addingCard = cards.find((c) => c.key === adding);

  function continueOn() {
    onContinue(
      cards.map((c) => ({ ...c, hasStatement: c.key in files })),
      cards.flatMap((c) => files[c.key]?.rows ?? []),
    );
  }

  if (addingCard) {
    return (
      <StatementFileReader
        budgetId={budgetId}
        intro={t("intro", { name: addingCard.name })}
        fileLabel={t("fileLabel", { name: addingCard.name })}
        continueLabel={t("readFile")}
        flipSign
        columnDetection={columnDetection}
        detectStatementColumns={detectStatementColumns}
        onRows={(rows, fileName) => {
          setFiles((current) => ({ ...current, [addingCard.key]: { fileName, rows } }));
          setAdding(null);
        }}
        onCancel={() => setAdding(null)}
      />
    );
  }

  return (
    <div className="space-y-200">
      <p className="text-body text-neutral-800">{t("explain")}</p>
      <ul className="space-y-2">
        {cards.map((card) => (
          <CardFileRow
            key={card.key}
            name={card.name}
            file={files[card.key]}
            onAdd={() => setAdding(card.key)}
            onRemove={() =>
              setFiles((current) => Object.fromEntries(Object.entries(current).filter(([k]) => k !== card.key)))
            }
          />
        ))}
      </ul>
      <div className="flex justify-end">
        <button type="button" onClick={continueOn} className={primaryButtonClass}>
          {t("continue")}
        </button>
      </div>
    </div>
  );
}
