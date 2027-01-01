import { numberToMilliunits } from "./money";

/**
 * The statement tool's card finder (#342, plan #336): which credit cards a
 * bank account paid, read from the rows of its statement. In Israel a card
 * shows on the bank account as one charge a month from its issuer, so a
 * card is found by matching each outflow's payee and memo against a list of
 * issuers, and told apart from another card of the same issuer by the last
 * four digits the row shows, when it shows them.
 *
 * Pure and client-safe: the statement never leaves the browser for this
 * (analysis only, #336). Amounts are milliunits.
 */

export type StatementRow = {
  /** yyyy-mm-dd, as File Import's preview parses it. */
  date: string;
  payeeName: string;
  memo: string;
  /** Milliunits; negative is money out of the bank account. */
  amount: number;
  /**
   * The row's other text cells (not its date, payee, memo or amount
   * columns), joined: a bank can print the card's digits in a column of
   * its own, such as a details column (#376).
   */
  details?: string;
};

export type CardIssuerId = "isracard" | "cal" | "max" | "amex" | "diners" | "generic";

type CardIssuer = {
  id: CardIssuerId;
  /** The card's default name in each UI language (brand names stay as the brand writes them). */
  labels: { en: string; he: string };
  patterns: readonly RegExp[];
};

// A Hebrew word has no \b in a JS regex (Hebrew letters aren't \w), so short
// Hebrew names are fenced by "not a Hebrew letter" on each side.
const HE = "\u05D0-\u05EA";
const heWord = (word: string) => new RegExp(`(?<![${HE}])${word}(?![${HE}])`);

/**
 * In match order: specific issuers first, the generic "credit card" wording
 * last, so "ישראכרט - כרטיס אשראי" is Isracard. Israeli issuers come first
 * since the owner's statements are Israeli; spellings cover Hebrew and the
 * English some banks print.
 */
const CARD_ISSUERS: readonly CardIssuer[] = [
  {
    id: "isracard",
    labels: { en: "Isracard", he: "ישראכרט" },
    patterns: [/ישראכרט/, /isracard/i],
  },
  {
    id: "cal",
    labels: { en: "Cal", he: "כאל" },
    patterns: [heWord("כאל"), /כרטיסי\s*אשראי\s*לישראל/, /\bvisa\s*cal\b/i, /\bcal\b/i],
  },
  {
    id: "max",
    labels: { en: "Max", he: "מקס" },
    patterns: [heWord("מקס"), /לאומי\s*קארד/, /\bmax\s*it\b/i, /\bleumi\s*card\b/i],
  },
  {
    id: "amex",
    labels: { en: "American Express", he: "אמריקן אקספרס" },
    patterns: [/אמריקן\s*אקספרס/, heWord("אמקס"), /american\s*express/i, /\bamex\b/i],
  },
  {
    id: "diners",
    labels: { en: "Diners", he: "דיינרס" },
    patterns: [/דיינרס/, /\bdiners\b/i],
  },
  {
    id: "generic",
    labels: { en: "Credit card", he: "כרטיס אשראי" },
    patterns: [/כרטיס(?:י)?\s*אשראי/, /credit\s*card/i, /\bcard\s*payment\b/i],
  },
];

/** The issuer a row's text names, or null. */
export function matchCardIssuer(text: string): CardIssuerId | null {
  for (const issuer of CARD_ISSUERS) {
    if (issuer.patterns.some((p) => p.test(text))) return issuer.id;
  }
  return null;
}

/**
 * The last four digits of the card, when the row shows them: the last run
 * of exactly four digits that isn't a likely year (19xx or 20xx), so a
 * memo like "חיוב 12/2026" isn't read as a card. Null when there's none.
 */
export function cardLastDigits(text: string): string | null {
  const runs = text.match(/(?<!\d)\d{4}(?!\d)/g) ?? [];
  const cards = runs.filter((run) => !/^(19|20)\d\d$/.test(run));
  return cards.length > 0 ? cards[cards.length - 1] : null;
}

export type FoundCard = {
  /** Stable within one statement: issuer and digits. */
  key: string;
  issuer: CardIssuerId;
  lastDigits: string | null;
  /** How many charges the statement shows for it. */
  charges: number;
  /** Sum of those charges, as a positive amount. */
  total: number;
  /** total spread over the months the statement covers, rounded. */
  monthlyAverage: number;
  /** yyyy-mm-dd of its latest charge. */
  lastChargeDate: string;
};

/**
 * How many calendar months the statement covers, from its first row's
 * month to its last row's, counting both. At least 1.
 */
export function statementMonthCount(rows: readonly StatementRow[]): number {
  const months = rows.map((r) => r.date.slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (months.length === 0) return 1;
  const [y1, m1] = months[0].split("-").map(Number);
  const [y2, m2] = months[months.length - 1].split("-").map(Number);
  return Math.max(1, (y2 - y1) * 12 + (m2 - m1) + 1);
}

/**
 * Which card a bank row charges, by its issuer and the digits it shows
 * anywhere in its text cells (#376):
 * the key findStatementCards groups by. Null when the row names no issuer.
 */
export function cardChargeOf(
  row: Pick<StatementRow, "payeeName" | "memo" | "details">,
): { key: string; issuer: CardIssuerId; lastDigits: string | null } | null {
  const text = `${row.payeeName} ${row.memo} ${row.details ?? ""}`;
  const issuer = matchCardIssuer(text);
  if (!issuer) return null;
  const lastDigits = cardLastDigits(text);
  return { key: `${issuer}:${lastDigits ?? ""}`, issuer, lastDigits };
}

/**
 * Every card the statement paid, biggest monthly average first. Only money
 * out counts: a refund from an issuer isn't a sign of a card of its own.
 */
export function findStatementCards(rows: readonly StatementRow[]): FoundCard[] {
  const months = statementMonthCount(rows);
  const found = new Map<string, Omit<FoundCard, "monthlyAverage">>();
  for (const row of rows) {
    if (row.amount >= 0) continue;
    const match = cardChargeOf(row);
    if (!match) continue;
    const { key, issuer, lastDigits } = match;
    const card = found.get(key) ?? {
      key,
      issuer,
      lastDigits,
      charges: 0,
      total: 0,
      lastChargeDate: row.date,
    };
    card.charges += 1;
    card.total += -row.amount;
    if (row.date > card.lastChargeDate) card.lastChargeDate = row.date;
    found.set(key, card);
  }
  return [...found.values()]
    .map((card) => ({ ...card, monthlyAverage: Math.round(card.total / months) }))
    .sort((a, b) => b.monthlyAverage - a.monthlyAverage || a.key.localeCompare(b.key));
}

/**
 * The name a found card is offered under: its issuer, a dash and its last
 * four digits, e.g. "Cal - 2731" or "כאל - 2731" (#376); the issuer alone
 * when the statement shows no digits.
 */
export function suggestedCardName(card: Pick<FoundCard, "issuer" | "lastDigits">, locale: string): string {
  const issuer = CARD_ISSUERS.find((i) => i.id === card.issuer);
  const label = issuer ? (locale === "he" ? issuer.labels.he : issuer.labels.en) : "";
  return card.lastDigits ? `${label} - ${card.lastDigits}` : label;
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/**
 * Whether the Budget already has an account of this name, so the tool
 * offers it as already open instead of making a second one (#336: add
 * only, never replace).
 */
export function isAccountNameTaken(name: string, existingNames: readonly string[]): boolean {
  const target = normalizeName(name);
  return target !== "" && existingNames.some((n) => normalizeName(n) === target);
}

/** The most cards one request may open: a guard against a runaway request, far above any real statement. */
export const MAX_CARDS_TO_OPEN = 20;
const MAX_CARD_NAME_LENGTH = 100;

export type CardToOpen = { name: string; balance: number };

/** The bank account the statement is from, opened with the cards (#370). */
export type BankToOpen = { name: string; balance: number };

/**
 * Reads the bank account the cards step opens with the cards (#370, ADR
 * 0038): JSON `{ name, balance }`, `balance` today's balance in the
 * Budget's currency units, typed by the user. It keeps its sign, since a
 * bank account can be overdrawn. Null when there's no name or no number.
 * Only the name and balance come: no statement row (ADR 0028).
 */
export function parseBankToOpen(json: string): BankToOpen | null {
  let bank: unknown;
  try {
    bank = JSON.parse(json);
  } catch {
    return null;
  }
  const raw = bank as { name?: unknown; balance?: unknown } | null;
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  const balance = Number(raw?.balance);
  if (!name || name.length > MAX_CARD_NAME_LENGTH || !Number.isFinite(balance)) return null;
  return { name, balance: numberToMilliunits(balance) };
}

/**
 * Reads the cards step's submit: a JSON list of `{ name, owed }`, `owed`
 * in the Budget's currency units. A card's balance is a debt, so it's the
 * negative of what it owes (the sign of `owed` is ignored). Null when the
 * list is empty, too long, or any card has no name or no number.
 */
export function parseCardsToOpen(json: string): CardToOpen[] | null {
  let cards: unknown;
  try {
    cards = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(cards) || cards.length === 0 || cards.length > MAX_CARDS_TO_OPEN) return null;
  const parsed: CardToOpen[] = [];
  for (const card of cards) {
    const name = typeof card?.name === "string" ? card.name.trim() : "";
    const owed = Number(card?.owed);
    if (!name || name.length > MAX_CARD_NAME_LENGTH || !Number.isFinite(owed)) return null;
    parsed.push({ name, balance: -numberToMilliunits(Math.abs(owed)) });
  }
  return parsed;
}

/**
 * Splits the cards into those to open and the names skipped because the
 * Budget, or an earlier card in the same list, already has that name.
 */
export function splitNewCards(
  cards: readonly CardToOpen[],
  existingNames: readonly string[],
): { toOpen: CardToOpen[]; skipped: string[] } {
  const toOpen: CardToOpen[] = [];
  const skipped: string[] = [];
  for (const card of cards) {
    if (isAccountNameTaken(card.name, [...existingNames, ...toOpen.map((c) => c.name)])) skipped.push(card.name);
    else toOpen.push(card);
  }
  return { toOpen, skipped };
}
