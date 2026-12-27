import { createHash, randomBytes } from "node:crypto";
import type { AuthError } from "@supabase/supabase-js";
import { Prisma, type AppInvite, type User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

/**
 * App Invites (ADR 0026): the App Admin's invite for someone to start a
 * Budget of their own. Sending one does two things: Supabase emails the
 * person (`auth.admin.inviteUserByEmail`, which also sets `invited_at`, the
 * mark the sign-in gate lets in), and the App Admin gets a one-time link to
 * send themselves. The link works once, for APP_INVITE_LINK_DAYS days.
 * Only its token's hash is stored.
 *
 * Resend is cancel + send again, as for Collaborator Invites (ADR 0003):
 * Supabase's invite call isn't idempotent.
 */
export const APP_INVITE_LINK_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The welcome page the one-time link opens. */
export const APP_INVITE_PATH = "/welcome";

export function newAppInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashAppInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function appInviteLink(origin: string, token: string): string {
  const url = new URL(`${APP_INVITE_PATH}/${token}`, origin);
  return url.toString();
}

export type AppInviteState = "pending" | "used" | "expired";

/** Where an App Invite's one-time link stands at `now`. */
export function appInviteState(
  invite: Pick<AppInvite, "usedAt" | "expiresAt">,
  now: Date = new Date(),
): AppInviteState {
  if (invite.usedAt) return "used";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return "pending";
}

function isAlreadyRegisteredError(error: AuthError): boolean {
  return (
    error.code === "email_exists" ||
    error.code === "user_already_exists" ||
    /already registered|already exists/i.test(error.message)
  );
}

export type SendAppInviteResult =
  | { ok: true; invite: AppInvite; link: string }
  | { ok: false; error: UserErrorInfo | string };

/**
 * Sends an App Invite. The caller must already have checked that the
 * signed-in User is the App Admin. An email that already has an account
 * gets nothing (#315): any signed-in User can already start a Budget from
 * the budget menu.
 */
export async function sendAppInvite({
  email: rawEmail,
  inviter,
  origin,
  now = new Date(),
}: {
  email: string;
  inviter: Pick<User, "id" | "email">;
  origin: string;
  now?: Date;
}): Promise<SendAppInviteResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return { ok: false, error: { key: "emailRequired" } };
  if (email === inviter.email.toLowerCase()) {
    return { ok: false, error: { key: "cantInviteYourself" } };
  }

  const existingUser = await prisma.user.findFirst({
    where: { email, deactivatedAt: null },
    select: { id: true },
  });
  if (existingUser) {
    return { ok: false, error: { key: "appInviteAccountExists", values: { email } } };
  }
  const existingInvite = await prisma.appInvite.findUnique({ where: { email } });
  if (existingInvite) {
    return { ok: false, error: { key: "appInvitePending", values: { email } } };
  }

  const callbackUrl = new URL("/auth/callback", origin).toString();
  let created: { id: string } | null = null;
  try {
    const { data, error } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
      redirectTo: callbackUrl,
    });
    if (error) {
      if (isAlreadyRegisteredError(error)) {
        return { ok: false, error: { key: "appInviteAccountExists", values: { email } } };
      }
      return { ok: false, error: error.message };
    }
    created = data.user ? { id: data.user.id } : null;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : { key: "inviteSendFailed" } };
  }

  const token = newAppInviteToken();
  try {
    const invite = await prisma.appInvite.create({
      data: {
        email,
        tokenHash: hashAppInviteToken(token),
        expiresAt: new Date(now.getTime() + APP_INVITE_LINK_DAYS * DAY_MS),
        invitedBy: inviter.id,
      },
    });
    return { ok: true, invite, link: appInviteLink(origin, token) };
  } catch (err) {
    // The row is what makes the invite exist: undo the Supabase user so the
    // emailed link doesn't keep working with nothing behind it.
    if (created) await createAdminClient().auth.admin.deleteUser(created.id);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: { key: "appInvitePending", values: { email } } };
    }
    throw err;
  }
}

/**
 * Cancels an App Invite: stops both the email and the one-time link. A
 * still-unused invite also deletes the unconfirmed Supabase user it made
 * (before the row, as revokeInvite does: if that fails, the row stays and
 * the cancel can be retried), and deactivates its mirrored User row so
 * the email is free again. A used one only loses its row; the person
 * keeps their account.
 */
export async function cancelAppInvite(invite: AppInvite): Promise<void> {
  if (!invite.usedAt) {
    const invited = await prisma.user.findFirst({
      where: { email: invite.email, deactivatedAt: null },
      select: { id: true },
    });
    if (invited) {
      const { error } = await createAdminClient().auth.admin.deleteUser(invited.id);
      if (error) throw new Error(`Failed to cancel App Invite: ${error.message}`);
      // Nothing deletes the mirrored User row with the auth user, and an
      // active row keeps the email taken: Resend, or a later invite, would
      // read it as an existing account. Deactivate it, as deleting an
      // account does (ADR 0005); it never signed in, so it owns nothing.
      await prisma.user.update({ where: { id: invited.id }, data: { deactivatedAt: new Date() } });
    }
  }
  await prisma.appInvite.delete({ where: { id: invite.id } });
}

/** Resend: cancel, then send a fresh email and a new one-time link. */
export async function resendAppInvite(
  invite: AppInvite,
  inviter: Pick<User, "id" | "email">,
  origin: string,
): Promise<SendAppInviteResult> {
  await cancelAppInvite(invite);
  return sendAppInvite({ email: invite.email, inviter, origin });
}

/** The App Invite a one-time link's token names, or null. */
export async function findAppInviteByToken(token: string): Promise<AppInvite | null> {
  if (!token) return null;
  return prisma.appInvite.findUnique({ where: { tokenHash: hashAppInviteToken(token) } });
}

/**
 * Marks this User's App Invite used, at the moment a sign-in completes
 * (the auth callback, and e2e's login shortcut), so its one-time link
 * stops working. Does nothing when there's none or it's already used.
 */
export async function markAppInviteUsed(user: Pick<User, "email">, now: Date = new Date()): Promise<void> {
  await prisma.appInvite.updateMany({
    where: { email: user.email.toLowerCase(), usedAt: null },
    data: { usedAt: now },
  });
}

/** An App Invite not yet used, as the App Admin's Invites page lists it. */
export type OpenAppInvite = {
  id: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
  state: Exclude<AppInviteState, "used">;
};

/**
 * The App Invites still waiting on the person, newest first: pending ones
 * and ones whose link expired (Resend gives those a new link). A used
 * invite has done its job, so the page leaves it out.
 */
export async function listOpenAppInvites(now: Date = new Date()): Promise<OpenAppInvite[]> {
  const invites = await prisma.appInvite.findMany({
    where: { usedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, email: true, createdAt: true, expiresAt: true, usedAt: true },
  });
  return invites.map(({ usedAt, ...invite }) => ({
    ...invite,
    state: appInviteState({ usedAt, expiresAt: invite.expiresAt }, now) === "pending" ? "pending" : "expired",
  }));
}

/** What the welcome page shows for a one-time link (#323). */
export type WelcomeInvite =
  | { state: "pending"; email: string; inviterEmail: string }
  | { state: "used" | "expired" | "missing" };

/**
 * Reads a one-time link: who it's for and who sent it while it still
 * works; otherwise only why it doesn't. A cancelled invite has no row, so
 * it reads as missing, the same as a token that was never issued.
 */
export async function welcomeInviteFor(token: string, now: Date = new Date()): Promise<WelcomeInvite> {
  if (!token) return { state: "missing" };
  const invite = await prisma.appInvite.findUnique({
    where: { tokenHash: hashAppInviteToken(token) },
    include: { inviter: { select: { email: true } } },
  });
  if (!invite) return { state: "missing" };
  const state = appInviteState(invite, now);
  if (state !== "pending") return { state };
  return { state, email: invite.email, inviterEmail: invite.inviter.email };
}
