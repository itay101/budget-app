"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAppAdmin } from "@/lib/appAdminAccess";
import { cancelAppInvite, resendAppInvite, sendAppInvite } from "@/lib/appInvites";
import type { InlineActionError } from "@/lib/userErrorInfo";

const INVITES_PATH = "/manage/invites";

/** What Send and Resend answer: the one-time link to copy, or why not. */
export type AppInviteActionResult = { link?: string; email?: string; error?: InlineActionError };

async function requestOrigin(): Promise<string> {
  const headerList = await headers();
  const origin = headerList.get("origin");
  if (origin) return origin;
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

/**
 * Sends an App Invite (#330, ADR 0026), App Admin only: Supabase emails
 * the person, and the App Admin gets the one-time link back to copy.
 */
export async function sendAppInviteAction(formData: FormData): Promise<AppInviteActionResult> {
  const admin = await requireAppAdmin();
  const result = await sendAppInvite({
    email: String(formData.get("email") ?? ""),
    inviter: admin,
    origin: await requestOrigin(),
  });
  if (!result.ok) return { error: result.error };
  revalidatePath(INVITES_PATH);
  return { link: result.link, email: result.invite.email };
}

/** Cancels an App Invite: the email's link and the one-time link both stop. */
export async function cancelAppInviteAction(formData: FormData): Promise<void> {
  await requireAppAdmin();
  const invite = await prisma.appInvite.findUnique({ where: { id: String(formData.get("inviteId") ?? "") } });
  if (invite) await cancelAppInvite(invite);
  revalidatePath(INVITES_PATH);
}

/** Resend: a fresh email and a new one-time link; the old link stops. */
export async function resendAppInviteAction(formData: FormData): Promise<AppInviteActionResult> {
  const admin = await requireAppAdmin();
  const invite = await prisma.appInvite.findUnique({ where: { id: String(formData.get("inviteId") ?? "") } });
  if (!invite) {
    revalidatePath(INVITES_PATH);
    return { error: { key: "appInviteGone" } };
  }
  const result = await resendAppInvite(invite, admin, await requestOrigin());
  revalidatePath(INVITES_PATH);
  if (!result.ok) return { error: result.error };
  return { link: result.link, email: result.invite.email };
}
