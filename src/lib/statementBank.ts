/**
 * Which bank account a statement is from, read from what the file says
 * about itself (#381): its file name and the lines above its header row,
 * where a bank's export prints its name and the account's number. Never the
 * transaction rows, whose payees can name other banks. Pure and
 * client-safe; the file never leaves the browser (docs/adr/0028).
 */

type Bank = {
  id: string;
  labels: { en: string; he: string };
  patterns: readonly RegExp[];
  /** The bank's code in Israel's bank-branch-account numbers, e.g. 12 in 12-612-123456. */
  codes: readonly number[];
};

/** Israeli banks first, since the owner's statements are Israeli; Hebrew and the English some exports print. */
const BANKS: readonly Bank[] = [
  { id: "hapoalim", labels: { en: "Bank Hapoalim", he: "בנק הפועלים" }, patterns: [/הפועלים/, /hapoalim/i, /\bpoalim\b/i], codes: [12] },
  { id: "leumi", labels: { en: "Bank Leumi", he: "בנק לאומי" }, patterns: [/(?<!קארד )לאומי(?! קארד)/, /\bleumi\b(?!\s*card)/i], codes: [10] },
  { id: "discount", labels: { en: "Discount Bank", he: "בנק דיסקונט" }, patterns: [/דיסקונט/, /\bdiscount\s*bank\b/i], codes: [11] },
  { id: "mizrahi", labels: { en: "Mizrahi Tefahot", he: "מזרחי טפחות" }, patterns: [/מזרחי/, /טפחות/, /\bmizrahi\b/i], codes: [20] },
  { id: "fibi", labels: { en: "First International Bank", he: "הבינלאומי" }, patterns: [/הבינלאומי/, /\bfibi\b/i, /first\s*international/i], codes: [31] },
  { id: "mercantile", labels: { en: "Mercantile Bank", he: "בנק מרכנתיל" }, patterns: [/מרכנתיל/, /\bmercantile\b/i], codes: [17] },
  { id: "jerusalem", labels: { en: "Bank of Jerusalem", he: "בנק ירושלים" }, patterns: [/בנק\s*ירושלים/, /bank\s*of\s*jerusalem/i], codes: [54] },
  { id: "otsar", labels: { en: "Otsar Ha-Hayal", he: "אוצר החייל" }, patterns: [/אוצר\s*החייל/, /\botsar\b/i], codes: [14] },
  { id: "massad", labels: { en: "Bank Massad", he: "בנק מסד" }, patterns: [/בנק\s*מסד/, /\bmassad\b/i], codes: [46] },
  { id: "yahav", labels: { en: "Bank Yahav", he: "בנק יהב" }, patterns: [/בנק\s*יהב/, /\byahav\b/i], codes: [4] },
  { id: "onezero", labels: { en: "One Zero", he: "וואן זירו" }, patterns: [/וואן\s*זירו/, /\bone\s*zero\b/i], codes: [18] },
];

/** The bank's code and the account's number, as a bank-branch-account number shows them. */
function fullNumber(text: string): { code: number; number: string } | null {
  const match = text.match(/(?<!\d)(\d{1,2})[-/ ](\d{3})[-/ ](\d{4,9})(?!\d)/);
  return match ? { code: Number(match[1]), number: `${match[2]}-${match[3]}` } : null;
}

/**
 * The account's number as the file prints it: bank-branch-account
 * ("12-612-123456"), branch-account ("612-123456"), or a number after the
 * word for account ("חשבון 123456", "Account no. 123456"). The branch and
 * account are kept ("612-123456"), the bank's own code dropped. Null when
 * there's none.
 */
export function accountNumberIn(text: string): string | null {
  const full = fullNumber(text);
  if (full) return full.number;
  const branched = text.match(/(?<!\d)(\d{3})[-/](\d{4,9})(?!\d)/);
  if (branched) return `${branched[1]}-${branched[2]}`;
  const labelled = text.match(/(?:חשבון|account(?:\s*(?:no\.?|number|#))?)\s*[:#]?\s*(\d{4,12})(?!\d)/i);
  return labelled ? labelled[1] : null;
}

export type StatementAccount = { bankId: string | null; number: string | null };

/**
 * The bank and account number a statement shows about itself, from its
 * file name and the rows above its header row: the bank by its name, or
 * by its code in a bank-branch-account number.
 */
export function statementAccount(fileName: string, preamble: readonly (readonly string[])[]): StatementAccount {
  const text = [fileName.replace(/\.[a-z0-9]+$/i, ""), ...preamble.map((row) => row.join(" "))].join(" ");
  // The bank's name where the file prints it, else the bank code in a bank-branch-account
  // number (#382: an export may show only "12-612-123456", with no name).
  const code = fullNumber(text)?.code;
  const bank = BANKS.find((b) => b.patterns.some((p) => p.test(text))) ?? BANKS.find((b) => code !== undefined && b.codes.includes(code));
  return { bankId: bank?.id ?? null, number: accountNumberIn(text) };
}

/**
 * The name the bank account is offered under: the bank, a dash and the
 * account's number ("Bank Hapoalim - 612-123456"), like a card's (#376);
 * `fallback` (Checking) takes the bank's place when the file names none.
 */
export function suggestedBankName(account: StatementAccount, locale: string, fallback: string): string {
  const bank = BANKS.find((b) => b.id === account.bankId);
  const label = bank ? (locale === "he" ? bank.labels.he : bank.labels.en) : fallback;
  return account.number ? `${label} - ${account.number}` : label;
}
