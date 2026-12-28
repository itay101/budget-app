"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CURRENT_BUDGET_COOKIE } from "@/lib/budget";
import { getCurrentUser } from "@/lib/auth";
import { deactivateUser } from "@/lib/accountRemoval";
import type { InlineActionError } from "@/lib/userErrorInfo";

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}

/**
 * "Delete your account" (ADR 0004): deactivates the signed-in User and
 * deletes their Supabase credentials, by deactivateUser
 * (src/lib/accountRemoval.ts, shared with the App Admin's Remove). Refused
 * while they own a Budget that still has Collaborators: they must
 * transfer ownership or delete each such Budget first (the returned
 * `error`, for the UI to show).
 */
export async function deactivateAccount(): Promise<{ error?: InlineActionError }> {
  const user = await getCurrentUser();
  const result = await deactivateUser(user, user.id);
  if (!result.ok) {
    return { error: { key: "budgetHasCollaborators", values: { name: result.blockingBudgetName } } };
  }

  // deactivateUser's admin.deleteUser already killed this session (the
  // underlying auth.users row is gone), so a client-side signOut call
  // failing here doesn't leave anything actually signed in — it just
  // clears the local session cookie, best-effort.
  const supabase = await createClient();
  await supabase.auth.signOut().catch(() => {});
  (await cookies()).delete(CURRENT_BUDGET_COOKIE);
  redirect("/sign-in");
}
