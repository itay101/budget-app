/**
 * Payee Rename Rules (#276, ADR 0021): which payee a File Import gives a
 * row, from the bank's payee text. Pure, so the Payees page and the import
 * read the rules the same way.
 */

/** The kinds a rule can be, in the order the Payees page offers them.
 * Mirrors the `PayeeRenameRuleKind` enum in prisma/schema.prisma. */
export const RENAME_RULE_KINDS = ["CONTAINS", "IS", "STARTS_WITH", "ENDS_WITH"] as const;
export type RenameRuleKind = (typeof RENAME_RULE_KINDS)[number];

/** The longest text a rule may have. Bank payee fields are far shorter. */
export const RENAME_RULE_TEXT_MAX = 100;

export function isRenameRuleKind(value: unknown): value is RenameRuleKind {
  return typeof value === "string" && (RENAME_RULE_KINDS as readonly string[]).includes(value);
}

/** Trimmed, runs of spaces collapsed to one, any case (ADR 0021). */
export function renameRuleKey(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

type Rule = { kind: RenameRuleKind; text: string };

/** Whether `rule` matches the imported payee name. An empty rule text
 * never matches, so a stray blank rule can't catch every row. */
export function renameRuleMatches(rule: Rule, importedName: string): boolean {
  const text = renameRuleKey(rule.text);
  if (!text) return false;
  const name = renameRuleKey(importedName);
  switch (rule.kind) {
    case "IS":
      return name === text;
    case "CONTAINS":
      return name.includes(text);
    case "STARTS_WITH":
      return name.startsWith(text);
    case "ENDS_WITH":
      return name.endsWith(text);
  }
}

/**
 * The rule that decides an imported name, or null when none matches. When
 * several match, an "is" rule wins, then the longest text, then the oldest
 * rule, so the same rules always give the same payee.
 */
export function pickRenameRule<T extends Rule & { createdAt: Date }>(
  rules: readonly T[],
  importedName: string,
): T | null {
  let best: T | null = null;
  for (const rule of rules) {
    if (!renameRuleMatches(rule, importedName)) continue;
    if (!best || outranks(rule, best)) best = rule;
  }
  return best;
}

function outranks(rule: Rule & { createdAt: Date }, other: Rule & { createdAt: Date }): boolean {
  const exact = Number(rule.kind === "IS") - Number(other.kind === "IS");
  if (exact !== 0) return exact > 0;
  const length = renameRuleKey(rule.text).length - renameRuleKey(other.text).length;
  if (length !== 0) return length > 0;
  return rule.createdAt.getTime() < other.createdAt.getTime();
}

/**
 * Another rule of the same kind and text (compared as `renameRuleKey`
 * does), if any. Only one of two such rules could ever win, so the second
 * is refused (ADR 0021). `exceptId` is the rule being edited.
 */
export function findDuplicateRenameRule<T extends Rule & { id: string }>(
  rules: readonly T[],
  rule: Rule,
  exceptId?: string,
): T | null {
  const key = renameRuleKey(rule.text);
  return rules.find((other) => other.id !== exceptId && other.kind === rule.kind && renameRuleKey(other.text) === key) ?? null;
}
