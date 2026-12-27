import { formatMilliunits } from "@/lib/money";
import type { Target } from "@/lib/targets";

/** A yyyy-mm-dd date's month and year, as "Jun 2026". */
export function monthLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function dayLabel(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

type ReviewT = (key: "monthly" | "yearly" | "balance", values: Record<string, string>) => string;

/** A suggested target in words: "$435.00 a month", "$600.00 a year, due 14 Mar 2027", "$5,000.00 by Dec 2027". */
export function targetText(t: ReviewT, target: Target, currency: string, locale: string): string {
  const amount = formatMilliunits(target.amount, currency);
  if (target.kind === "BALANCE") {
    return t("balance", { amount, month: target.dueDate ? monthLabel(target.dueDate.toISOString().slice(0, 10), locale) : "" });
  }
  if (target.cadence === "YEARLY" && target.dueDate) return t("yearly", { amount, date: dayLabel(target.dueDate, locale) });
  return t("monthly", { amount });
}
