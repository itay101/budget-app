"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { parseApiAccess } from "@/lib/apiGrants";
import {
  approveAuthorizationRequest,
  consentRetryUrl,
  denyAuthorizationRequest,
} from "@/lib/oauthConsent";

/** The consent page's Allow (#278, ADR 0022): see approveAuthorizationRequest. */
export async function approveApiClient(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const authorizationId = String(formData.get("authorizationId") ?? "");
  const access = parseApiAccess(formData.get("access"));
  const url = await approveAuthorizationRequest(user.id, authorizationId, access);
  redirect(url ?? consentRetryUrl(authorizationId));
}

/** The consent page's Deny: see denyAuthorizationRequest. */
export async function denyApiClient(formData: FormData): Promise<void> {
  await getCurrentUser();
  const authorizationId = String(formData.get("authorizationId") ?? "");
  const url = await denyAuthorizationRequest(authorizationId);
  redirect(url ?? consentRetryUrl(authorizationId));
}
