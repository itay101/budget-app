import { isColumnDetectionEnabled } from "./importColumnDetection";
import { SPENDING_GROUP_HINTS, SPENDING_GROUP_IDS, isSpendingGroupId, type SpendingGroupId } from "./spendingGroups";
import type { PayeeSpend } from "./statementSpending";

/**
 * Sorting the Statement Tool's payees into spending groups with the app's
 * own AI (#343, docs/adr/0029). Only distinct payee names are sent: no
 * amount, date, account or card number. These are the limits, the prompt
 * and the answer's checks; the call itself is payeeSortingCall.
 */

/** The most payees one request sorts: the biggest spenders first, the rest stay for the user. */
export const MAX_SORT_PAYEES = 300;
/** Longer names are cut to this before they're sent. */
export const MAX_SORT_NAME_LENGTH = 60;
/** The server gives the model this long. */
export const SORT_TIMEOUT_MS = 20_000;

/** The names to send, in the order answers come back: no card lines, cut to length, at most MAX_SORT_PAYEES. */
export function payeesToSort(payees: readonly PayeeSpend[]): PayeeSpend[] {
  return payees.filter((p) => !p.cardLump).slice(0, MAX_SORT_PAYEES);
}

export function sortRequestNames(payees: readonly PayeeSpend[]): string[] {
  return payees.map((p) => p.name.slice(0, MAX_SORT_NAME_LENGTH));
}

/** The names a request carries, or null when sorting is off or the request breaks the limits. */
export function parseSortNames(names: unknown, env: Record<string, string | undefined>): string[] | null {
  if (!isColumnDetectionEnabled(env)) return null;
  if (!Array.isArray(names) || names.length === 0 || names.length > MAX_SORT_PAYEES) return null;
  if (!names.every((n) => typeof n === "string" && n.length > 0 && n.length <= MAX_SORT_NAME_LENGTH)) return null;
  return names as string[];
}

export const SORT_INSTRUCTIONS = `You sort the payees of a household's bank and credit card statements into spending groups.
You get a JSON array of payee names as the statement prints them, indexed from 0. Names may be in Hebrew or English and may be cut short.
Answer with one group for every index. The groups:
${SPENDING_GROUP_IDS.map((id) => `- ${id}: ${SPENDING_GROUP_HINTS[id]}`).join("\n")}
When a name doesn't tell you, use "other". Never invent an index.`;

export function buildSortPrompt(names: readonly string[]): string {
  return `Payees:\n${JSON.stringify(names)}`;
}

/** The model's answer as one group (or null) per sent name, ignoring anything malformed or out of range. */
export function normalizeSortAnswer(raw: unknown, count: number): (SpendingGroupId | null)[] {
  const result: (SpendingGroupId | null)[] = Array.from({ length: count }, () => null);
  const groups = (raw as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups)) return result;
  for (const item of groups) {
    const index = (item as { index?: unknown })?.index;
    const group = (item as { group?: unknown })?.group;
    if (Number.isInteger(index) && (index as number) >= 0 && (index as number) < count && isSpendingGroupId(group)) {
      result[index as number] = group;
    }
  }
  return result;
}

/** Each sent payee's group from the answer, keyed by payee; payees with no answer are left out. */
export function groupsFromAnswer(
  sent: readonly PayeeSpend[],
  answer: readonly (SpendingGroupId | null)[],
): Record<string, SpendingGroupId> {
  const groups: Record<string, SpendingGroupId> = {};
  sent.forEach((payee, i) => {
    const group = answer[i];
    if (group) groups[payee.key] = group;
  });
  return groups;
}
