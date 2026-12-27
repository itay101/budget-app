import type { SpendingGroupId } from "./spendingGroups";
import { cardChargeOf, statementMonthCount, type StatementRow } from "./statementCards";

/**
 * The Statement Tool's spending view (#343, plan #336): who the money went
 * to over the statement's months, net of refunds, ready to sort into
 * spending groups. Pure and client-side (docs/adr/0028). Amounts are
 * milliunits; a payee's total is what was spent there, as a positive amount.
 */

export type PayeeSpend = {
  /** The payee's name, normalized: what sorting answers are keyed by. */
  key: string;
  /** The name as the statement first shows it. */
  name: string;
  total: number;
  count: number;
  /**
   * A card the bank paid whose own statement wasn't added: its monthly
   * charges stand in for its spending, as one line that isn't sent to the
   * AI (there's no payee to sort it by).
   */
  cardLump: boolean;
  /** What was spent there in each month, keyed "yyyy-mm". */
  byMonth: Record<string, number>;
  /** The biggest single charge, for when a rare cost falls due (#344). */
  largest: { date: string; amount: number };
};

export type CardForSpending = {
  /** The card's key from findStatementCards, or the cards step's own key for one the user added. */
  key: string;
  name: string;
  /** Whether the card's own statement was added. */
  hasStatement: boolean;
};

function payeeKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

type Spent = { key: string; name: string; date: string; amount: number; cardLump?: boolean };

function addSpend(map: Map<string, PayeeSpend>, { key, name, date, amount, cardLump = false }: Spent) {
  const entry = map.get(key) ?? { key, name, total: 0, count: 0, cardLump, byMonth: {}, largest: { date, amount } };
  entry.total += amount;
  entry.count += 1;
  const month = date.slice(0, 7);
  entry.byMonth[month] = (entry.byMonth[month] ?? 0) + amount;
  if (amount > entry.largest.amount) entry.largest = { date, amount };
  map.set(key, entry);
}

function addPayeeSpend(map: Map<string, PayeeSpend>, row: StatementRow) {
  const name = row.payeeName.trim();
  if (name) addSpend(map, { key: payeeKey(name), name, date: row.date, amount: -row.amount });
}

/**
 * Spending by payee. Bank money out counts, except a card's charges when
 * that card's statement was added (its purchases count instead) or when it
 * stands in as the card's one line (a card with no statement). Money in on
 * the bank (pay, transfers in) isn't spending. Card statement rows count in
 * full, so a refund lowers its payee's total. Payees whose net is zero or
 * less are left out. Biggest spend first.
 */
export function buildSpending(input: {
  bankRows: readonly StatementRow[];
  cards: readonly CardForSpending[];
  /** Card statement rows, purchases negative (as readStatementRows gives them with the sign flipped). */
  cardRows: readonly StatementRow[];
}): PayeeSpend[] {
  const cards = new Map(input.cards.map((c) => [c.key, c]));
  const spend = new Map<string, PayeeSpend>();
  for (const row of input.bankRows) {
    if (row.amount >= 0) continue;
    const card = cards.get(cardChargeOf(row)?.key ?? "");
    if (card?.hasStatement) continue;
    if (card) addSpend(spend, { key: `card:${card.key}`, name: card.name, date: row.date, amount: -row.amount, cardLump: true });
    else addPayeeSpend(spend, row);
  }
  for (const row of input.cardRows) addPayeeSpend(spend, row);
  return [...spend.values()]
    .filter((p) => p.total > 0)
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

export type GroupTotal = { group: SpendingGroupId; total: number; monthlyAverage: number };

/** A spending group's payees added up: the total, what each month came to and the biggest charge. */
export type GroupSpend = {
  group: SpendingGroupId;
  total: number;
  byMonth: Record<string, number>;
  largest: { date: string; amount: number };
};

function addToGroup(totals: Map<SpendingGroupId, GroupSpend>, group: SpendingGroupId, payee: PayeeSpend) {
  const entry = totals.get(group) ?? { group, total: 0, byMonth: {}, largest: payee.largest };
  entry.total += payee.total;
  for (const [month, amount] of Object.entries(payee.byMonth)) {
    entry.byMonth[month] = (entry.byMonth[month] ?? 0) + amount;
  }
  if (payee.largest.amount > entry.largest.amount) entry.largest = payee.largest;
  totals.set(group, entry);
}

/**
 * Each spending group's payees added up, biggest first. "Not spending" is
 * left out. A payee with no group yet counts as Other.
 */
export function groupSpend(
  payees: readonly PayeeSpend[],
  groups: Readonly<Record<string, SpendingGroupId>>,
): GroupSpend[] {
  const totals = new Map<SpendingGroupId, GroupSpend>();
  for (const payee of payees) {
    const group = groups[payee.key] ?? "other";
    if (group !== "notSpending") addToGroup(totals, group, payee);
  }
  return [...totals.values()].sort((a, b) => b.total - a.total || a.group.localeCompare(b.group));
}

/** Totals per spending group over `months`, biggest first (groupSpend). */
export function spendingByGroup(
  payees: readonly PayeeSpend[],
  groups: Readonly<Record<string, SpendingGroupId>>,
  months: number,
): GroupTotal[] {
  return groupSpend(payees, groups).map(({ group, total }) => ({
    group,
    total,
    monthlyAverage: Math.round(total / Math.max(1, months)),
  }));
}

/** The months the spending covers: the bank statement's span (statementMonthCount). */
export const spendingMonths = (bankRows: readonly StatementRow[]) => statementMonthCount(bankRows);
