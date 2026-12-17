"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { deleteApiGrant } from "@/lib/apiGrants";

/**
 * Disconnects an API Client (#278, ADR 0022): deletes the User's API
 * Grant first, which stops every API request from that client at once,
 * then revokes the consent in Supabase, which ends the client's sessions
 * and refresh tokens so it can't get a new token either.
 */
export async function disconnectApiClient(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const clientId = String(formData.get("clientId") ?? "");
  if (!clientId) return;

  await deleteApiGrant(user.id, clientId);
  const supabase = await createClient();
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
  if (error) {
    // The grant is already gone, so the API refuses the client either way;
    // the page lists the client again while Supabase still has it.
    console.error("Supabase didn't revoke the OAuth consent", error);
  }
  revalidatePath("/connected-apps");
}
