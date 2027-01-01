"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess } from "@/lib/authorization";
import { parseDetectionSample, type RawColumnDetection } from "@/lib/importColumnDetection";
import { callColumnDetection } from "@/lib/importColumnDetectionCall";
import { isAccountNameTaken, parseBankToOpen, parseCardsToOpen, splitNewCards, type BankToOpen } from "@/lib/statementCards";
import { parseSortNames } from "@/lib/payeeSorting";
import { callPayeeSorting } from "@/lib/payeeSortingCall";
import { UserError } from "@/lib/userError";
import { parseApplyPlan } from "@/lib/statementApply";
import { parseSavedAnalysis } from "@/lib/statementAnalysis";
import { markStatementAnalysisApplied } from "@/lib/gettingStarted";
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

/** The bank account from the cards step's `bank` field, if it sent one. */
function bankFromForm(formData: FormData): BankToOpen | null {
  const raw = formData.get("bank");
  if (raw === null || raw === "") return null;
  const bank = parseBankToOpen(String(raw));
  if (!bank) throw new UserError("statementCardsInvalid");
  return bank;
}

/**
 * Opens what the user confirmed on the statement tool's cards step (#342,
 * plan #336): the bank account the statement is from, as a Checking account
 * with today's balance (#370, ADR 0038), and the cards it paid as Credit
 * Card accounts, each with the amount owed today as its Starting Balance
 * (parseCardsToOpen). Either may be left out, not both. Add only: an
 * account whose name the Budget already has is skipped, never merged or
 * replaced. All or nothing, in one transaction.
 */
export async function openStatementCards(
  formData: FormData,
): Promise<{ bank: { id: string; name: string } | null; opened: { id: string; name: string }[]; skipped: string[] }> {
  const { user, budget } = await requireBudgetAccess(String(formData.get("budgetId") ?? ""));
  const bank = bankFromForm(formData);
  const rawCards = String(formData.get("cards") ?? "[]");
  const cards = rawCards === "[]" ? [] : parseCardsToOpen(rawCards);
  if (!cards || (cards.length === 0 && !bank)) throw new UserError("statementCardsInvalid");

  const existing = await prisma.account.findMany({
    where: { budgetId: budget.id },
    select: { name: true },
  });
  const existingNames = existing.map((a) => a.name);
  const bankTaken = bank !== null && isAccountNameTaken(bank.name, existingNames);
  const { toOpen, skipped } = splitNewCards(
    cards,
    bank && !bankTaken ? [...existingNames, bank.name] : existingNames,
  );
  if (bank && bankTaken) skipped.unshift(bank.name);

  const result = await prisma.$transaction(async (tx) => {
    let openedBank: { id: string; name: string } | null = null;
    if (bank && !bankTaken) {
      const id = await createAccountRecord(tx, {
        budgetId: budget.id,
        actorId: user.id,
        name: bank.name,
        type: "CHECKING",
        balance: bank.balance,
      });
      openedBank = { id, name: bank.name };
    }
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
    return { bank: openedBank, opened: ids };
  });

  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
  revalidatePath("/budget");
  revalidatePath("/statements");
  return { ...result, skipped };
}

/**
 * Applies the categories and targets the user kept on the statement tool's
 * review step (#344, docs/adr/0031). Add only: nothing is deleted or
 * renamed, a category name the Budget has is used rather than duplicated,
 * and its target is replaced only when the user ticked to. Targets start
 * this month. All or nothing, in one transaction. The saved analysis is
 * then marked applied, which ticks the checklist's statement step (#382).
 */
export async function applyStatementPlan(formData: FormData): Promise<AppliedPlan> {
  const { user, budget } = await requireBudgetAccess(String(formData.get("budgetId") ?? ""));
  const plan = parseApplyPlan(String(formData.get("plan") ?? ""));
  const result = await prisma.$transaction(
    (tx) => applyPlanRecords(tx, { budgetId: budget.id, actorId: user.id, month: currentBudgetMonth(), plan }),
    { timeout: 30_000 },
  );
  await markStatementAnalysisApplied(budget.id);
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
