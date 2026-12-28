"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAppAdmin } from "@/lib/appAdminAccess";
import { blockUser, unblockUser } from "@/lib/userBlocking";
import { removeUser } from "@/lib/accountRemoval";
import { FIRST_BUDGET_PATH } from "@/lib/budget";
import { startOverUser } from "@/lib/startOver";
import type { InlineActionError } from "@/lib/userErrorInfo";

const USERS_PATH = "/manage/users";

/** What a Users tab action answers: nothing when it worked, else why not. */
export type UserActionResult = { error?: InlineActionError };

/** Blocks a User (#360, ADR 0035), App Admin only. */
export async function blockUserAction(formData: FormData): Promise<UserActionResult> {
  const admin = await requireAppAdmin();
  const result = await blockUser(String(formData.get("userId") ?? ""), admin);
  revalidatePath(USERS_PATH);
  return result.ok ? {} : { error: result.error };
}

/** Unblocks a User: they can sign in again, with nothing lost. */
export async function unblockUserAction(formData: FormData): Promise<UserActionResult> {
  const admin = await requireAppAdmin();
  const result = await unblockUser(String(formData.get("userId") ?? ""), admin);
  revalidatePath(USERS_PATH);
  return result.ok ? {} : { error: result.error };
}

/**
 * Removes a User's account (#361, ADR 0036), App Admin only: the same as
 * their own "Delete your account", and it can't be undone.
 */
export async function removeUserAction(formData: FormData): Promise<UserActionResult> {
  const admin = await requireAppAdmin();
  const result = await removeUser(String(formData.get("userId") ?? ""), admin);
  revalidatePath(USERS_PATH);
  return result.ok ? {} : { error: result.error };
}

/**
 * Starts a User over (#362, ADR 0037), App Admin only: their Budgets
 * become archives and their next page is the start question. On the App
 * Admin's own account that page comes right away.
 */
export async function startOverUserAction(formData: FormData): Promise<UserActionResult> {
  const admin = await requireAppAdmin();
  const userId = String(formData.get("userId") ?? "");
  const result = await startOverUser(userId, admin);
  revalidatePath(USERS_PATH);
  if (!result.ok) return { error: result.error };
  if (userId === admin.id) redirect(FIRST_BUDGET_PATH);
  return {};
}
