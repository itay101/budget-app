"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePayeeAccess, requirePayeeRenameRuleAccess } from "@/lib/authorization";
import { auditedCreate, auditedDelete, auditedUpdate } from "@/lib/audit";
import { isLockedPayeeName } from "@/lib/payeeManagement";
import {
  findDuplicateRenameRule,
  isRenameRuleKind,
  RENAME_RULE_TEXT_MAX,
  type RenameRuleKind,
} from "@/lib/payeeRenameRules";
import { UserError } from "@/lib/userError";

/**
 * Payee Rename Rules (#276, ADR 0021): add, edit and remove the rules that
 * pick the payee of new imported rows. Every write is audited (ADR 0002).
 * A rule changes no existing transaction, so only the Payees page needs
 * refreshing.
 */

function revalidateRuleViews() {
  revalidatePath("/payees");
}

/** The kind and text a form sent, checked. The text is kept as typed,
 * trimmed: matching ignores case and spacing on its own. */
function readRule(formData: FormData): { kind: RenameRuleKind; text: string } {
  const kind = String(formData.get("kind") ?? "");
  const text = String(formData.get("text") ?? "").trim();
  if (!isRenameRuleKind(kind)) throw new Error("kind must be a rename rule kind");
  if (!text) throw new UserError("renameRuleTextRequired");
  if (text.length > RENAME_RULE_TEXT_MAX) {
    throw new UserError("renameRuleTextTooLong", { max: RENAME_RULE_TEXT_MAX });
  }
  return { kind, text };
}

/** The built-in payees can't have rules (ADR 0021). */
function assertRulesAllowed(payeeName: string) {
  if (isLockedPayeeName(payeeName)) throw new UserError("payeeLocked", { name: payeeName });
}

/** Refuses a rule another rule of the Budget already has (same kind and
 * text): only one of the two could ever win (ADR 0021). */
async function assertNotDuplicate(
  budgetId: string,
  rule: { kind: RenameRuleKind; text: string },
  exceptId?: string,
) {
  const rules = await prisma.payeeRenameRule.findMany({
    where: { budgetId },
    select: { id: true, kind: true, text: true, payee: { select: { name: true } } },
  });
  const duplicate = findDuplicateRenameRule(rules, rule, exceptId);
  if (duplicate) throw new UserError("renameRuleDuplicate", { payee: duplicate.payee.name });
}

/** Adds a rule to a payee. */
export async function addPayeeRenameRule(formData: FormData): Promise<void> {
  const payeeId = String(formData.get("payeeId") ?? "");
  if (!payeeId) throw new Error("payeeId is required");
  const rule = readRule(formData);

  const { user, budgetId, name } = await requirePayeeAccess(payeeId);
  assertRulesAllowed(name);
  await assertNotDuplicate(budgetId, rule);

  await prisma.$transaction((tx) =>
    auditedCreate({
      tx,
      budgetId,
      entityType: "PAYEE_RENAME_RULE",
      actorId: user.id,
      apply: () => tx.payeeRenameRule.create({ data: { budgetId, payeeId, ...rule } }),
      entityId: (created) => created.id,
      fields: () => ({ payeeId, ...rule }),
    }),
  );
  revalidateRuleViews();
}

/** Changes a rule's kind or text. */
export async function updatePayeeRenameRule(formData: FormData): Promise<void> {
  const ruleId = String(formData.get("ruleId") ?? "");
  if (!ruleId) throw new Error("ruleId is required");
  const rule = readRule(formData);

  const { user, budgetId, kind, text, payeeName } = await requirePayeeRenameRuleAccess(ruleId);
  assertRulesAllowed(payeeName);
  if (rule.kind === kind && rule.text === text) return;
  await assertNotDuplicate(budgetId, rule, ruleId);

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "PAYEE_RENAME_RULE",
      entityId: ruleId,
      actorId: user.id,
      before: { kind, text },
      after: rule,
      apply: () => tx.payeeRenameRule.update({ where: { id: ruleId }, data: rule }),
    }),
  );
  revalidateRuleViews();
}

/** Removes a rule. The payee and its transactions stay as they are. */
export async function deletePayeeRenameRule(formData: FormData): Promise<void> {
  const ruleId = String(formData.get("ruleId") ?? "");
  if (!ruleId) throw new Error("ruleId is required");

  const { user, budgetId, payeeId, kind, text } = await requirePayeeRenameRuleAccess(ruleId);

  await prisma.$transaction((tx) =>
    auditedDelete({
      tx,
      budgetId,
      entityType: "PAYEE_RENAME_RULE",
      entityId: ruleId,
      actorId: user.id,
      before: { payeeId, kind, text },
      apply: () => tx.payeeRenameRule.delete({ where: { id: ruleId } }),
    }),
  );
  revalidateRuleViews();
}
