"use server";

// Split transactions (#244 / ADR 0016). Saving a split writes its parent
// and replaces its lines in one database transaction; kept apart from
// ./actions so that file stays within the complexity gate.

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { numberToMilliunits } from "@/lib/money";
import { parseSplitLines } from "@/lib/splitLines";
import { UserError } from "@/lib/userError";
import { assertValidSplit, saveSplitTransactionAs, type SplitInput } from "./splitWrites";


function revalidateSplitPaths(accountIds: string[]): void {
  for (const id of new Set(accountIds)) revalidatePath(`/accounts/${id}`);
  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
  revalidatePath("/budget");
}

/** Reads the split fields every save sends; saveSplitTransactionAs
 * checks them. */
function parseSplitInput(formData: FormData): SplitInput {
  const dateInput = String(formData.get("date") ?? "");
  if (!dateInput) throw new UserError("dateRequired");
  const input: SplitInput = {
    date: new Date(dateInput),
    payeeName: String(formData.get("payeeName") ?? "").trim(),
    memo: String(formData.get("memo") ?? "").trim() || null,
    amount: numberToMilliunits(Number(formData.get("amount")) || 0),
    lines: parseSplitLines(String(formData.get("lines") ?? "[]")),
  };
  assertValidSplit(input);
  return input;
}

/** The split editor's save: see saveSplitTransactionAs. */
export async function saveSplitTransaction(formData: FormData): Promise<void> {
  const input = parseSplitInput(formData);
  const transactionId = String(formData.get("transactionId") ?? "");
  const actor = await getCurrentUser();
  const { accountIds } = await saveSplitTransactionAs(
    actor,
    transactionId ? { transactionId } : { accountId: String(formData.get("accountId") ?? "") },
    input,
  );
  revalidateSplitPaths(accountIds);
}
