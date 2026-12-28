"use server";

import { revalidatePath } from "next/cache";
import { requireAppAdmin } from "@/lib/appAdminAccess";
import { blockUser, unblockUser } from "@/lib/userBlocking";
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
