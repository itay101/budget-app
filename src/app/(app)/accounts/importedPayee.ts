// Which payee an imported row gets (#272 / ADR 0019, #276 / ADR 0021),
// shared by File Import and the row an undone Import Match brings back.

import type { Prisma } from "@prisma/client";
import { pickRenameRule, type RenameRuleKind } from "@/lib/payeeRenameRules";
import { findOrCreatePayee } from "./ledger";

export type ImportedPayee = (bankName: string) => Promise<string | null>;

/**
 * Resolves the bank's payee text of an imported row to a payee id. A
 * Payee Rename Rule that matches picks its payee (ADR 0021); otherwise the
 * payee of that name is reused or created. Either way a Hidden Payee stays
 * hidden: a bank's name on a row isn't the person choosing it (ADR 0020).
 * The Budget's rules are read once, on the first name, and each distinct
 * name is resolved once.
 */
export function importedPayeeResolver(
  tx: Prisma.TransactionClient,
  budgetId: string,
  actorId: string,
): ImportedPayee {
  const cache = new Map<string, string>();
  let rules: Promise<{ payeeId: string; kind: RenameRuleKind; text: string; createdAt: Date }[]> | null = null;
  return async (bankName) => {
    const name = bankName.trim();
    if (!name) return null;
    const key = name.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;
    rules ??= tx.payeeRenameRule.findMany({
      where: { budgetId },
      select: { payeeId: true, kind: true, text: true, createdAt: true },
    });
    const rule = pickRenameRule(await rules, name);
    const id = rule
      ? rule.payeeId
      : await findOrCreatePayee(tx, budgetId, name, actorId, { unhide: false });
    cache.set(key, id);
    return id;
  };
}
