"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess } from "@/lib/authorization";
import { parseDetectionSample, type RawColumnDetection } from "@/lib/importColumnDetection";
import { callColumnDetection } from "@/lib/importColumnDetectionCall";
import { parseCardsToOpen, splitNewCards } from "@/lib/statementCards";
import { parseSortNames } from "@/lib/payeeSorting";
import { callPayeeSorting } from "@/lib/payeeSortingCall";
import { UserError } from "@/lib/userError";
import { parseApplyPlan } from "@/lib/statementApply";
import { parseSavedAnalysis } from "@/lib/statementAnalysis";
import { currentBudgetMonth } from "@/lib/budgetMonth";
import { createAccountRecord } from "../accounts/createAccountRecord";
import { applyPlanRecords, type AppliedPlan } from "./applyStatementPlan";

/**
 * The statement tool's column detection (#342): the same masked sample and
 * AI call as File Import (docs/adr/0014), checked against the Budget the
 * tool is open on instead of an account. Resolves null when detection is
 * off or fails, and the tool falls back to the header heuristics.
 */
export async function detectStatementColumns(input: {
  budgetId: string;
  sample: string[][];
}): Promise<RawColumnDetection | null> {
  const sample = parseDetectionSample(input.sample, process.env);
  if (!sample) return null;
  await requireBudgetAccess(String(input.budgetId));
  return callColumnDetection(sample);
}

/**
 * Sorts the statement's payees into spending groups with the app's own AI
 * (#343, docs/adr/0029). Only the payee names arrive here, checked against
 * the limits (parseSortNames). Resolves the model's raw answer, which the
 * client checks (normalizeSortAnswer), or null when sorting is off or fails.
 */
export async function sortStatementPayees(input: { budgetId: string; names: string[] }): Promise<unknown> {
  const names = parseSortNames(input.names, process.env);
  if (!names) return null;
  await requireBudgetAccess(String(input.budgetId));
  return callPayeeSorting(names);
}

/**
 * Opens the cards the user confirmed on the statement tool's cards step
 * (#342, plan #336) as Credit Card accounts, each with the amount owed
 * today as its Starting Balance (parseCardsToOpen). Add only: a card whose
 * name the Budget already has is skipped, never merged or replaced. All or
 * nothing, in one transaction.
 */
export async function openStatementCards(
  formData: FormData,
): Promise<{ opened: { id: string; name: string }[]; skipped: string[] }> {
  const { user, budget } = await requireBudgetAccess(String(formData.get("budgetId") ?? ""));
  const cards = parseCardsToOpen(String(formData.get("cards") ?? ""));
  if (!cards) throw new UserError("statementCardsInvalid");

  const existing = await prisma.account.findMany({
    where: { budgetId: budget.id },
    select: { name: true },
  });
  const { toOpen, skipped } = splitNewCards(
    cards,
    existing.map((a) => a.name),
  );

  const opened = await prisma.$transaction(async (tx) => {
    const ids: { id: string; name: string }[] = [];
    for (const card of toOpen) {
      const id = await createAccountRecord(tx, {
        budgetId: budget.id,
        actorId: user.id,
        name: card.name,
        type: "CREDIT_CARD",
        balance: card.balance,
      });
      ids.push({ id, name: card.name });
    }
    return ids;
  });

  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
  revalidatePath("/budget");
  revalidatePath("/statements");
  return { opened, skipped };
}

/**
 * Applies the categories and targets the user kept on the statement tool's
 * review step (#344, docs/adr/0031). Add only: nothing is deleted or
 * renamed, a category name the Budget has is used rather than duplicated,
 * and its target is replaced only when the user ticked to. Targets start
 * this month. All or nothing, in one transaction.
 */
export async function applyStatementPlan(formData: FormData): Promise<AppliedPlan> {
  const { user, budget } = await requireBudgetAccess(String(formData.get("budgetId") ?? ""));
  const plan = parseApplyPlan(String(formData.get("plan") ?? ""));
  const result = await prisma.$transaction(
    (tx) => applyPlanRecords(tx, { budgetId: budget.id, actorId: user.id, month: currentBudgetMonth(), plan }),
    { timeout: 30_000 },
  );
  revalidatePath("/budget");
  revalidatePath("/statements");
  return result;
}

/** A saved analysis's largest size as JSON, well above what MAX_SAVED_PAYEES payees take. */
const MAX_ANALYSIS_BYTES = 1_000_000;

/**
 * Saves the statement tool's analysis to the Budget (ADR 0032), replacing
 * the one saved before: payee names, their groups, totals by month and the
 * goals, checked by parseSavedAnalysis. Never a statement file or row.
 * Owners and Collaborators can save it, like any other Budget data.
 */
export async function saveStatementAnalysis(input: { budgetId: string; analysis: unknown }): Promise<void> {
  const { budget } = await requireBudgetAccess(String(input.budgetId));
  const analysis = parseSavedAnalysis(input.analysis);
  if (!analysis || JSON.stringify(analysis).length > MAX_ANALYSIS_BYTES) throw new UserError("statementAnalysisInvalid");
  await prisma.statementAnalysis.upsert({
    where: { budgetId: budget.id },
    create: { budgetId: budget.id, data: analysis },
    update: { data: analysis },
  });
}

/** Removes the Budget's saved analysis (Start over, ADR 0032). */
export async function clearStatementAnalysis(input: { budgetId: string }): Promise<void> {
  const { budget } = await requireBudgetAccess(String(input.budgetId));
  await prisma.statementAnalysis.deleteMany({ where: { budgetId: budget.id } });
}
