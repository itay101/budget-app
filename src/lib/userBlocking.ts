import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadManagedUser } from "@/lib/managedUser";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

/**
 * Blocking a User from the Manage page (#360, ADR 0035). Two marks, so
 * neither path in can slip past: `User.blockedAt`, which every page and
 * the API/MCP check on each request, and a Supabase Auth ban, which stops
 * a new sign-in and the refresh of a session already open. Unblocking
 * lifts both, and nothing else changed, so nothing is lost.
 */

/** Supabase's longest practical ban: about a hundred years. Unblocking lifts it. */
const BAN_DURATION = "876000h";

export type BlockResult = { ok: true } | { ok: false; error: UserErrorInfo };

/**
 * Blocks a User. The caller must already have checked that `admin` is the
 * App Admin. The database mark goes first, so the next request is refused
 * even if the Supabase call then fails (the error is thrown, and Block can
 * be pressed again).
 */
export async function blockUser(userId: string, admin: Pick<User, "id">, now: Date = new Date()): Promise<BlockResult> {
  const loaded = await loadManagedUser(userId, admin);
  if (!loaded.ok) return loaded;
  const target = loaded.user;

  if (!target.blockedAt) {
    await prisma.user.update({ where: { id: target.id }, data: { blockedAt: now } });
  }
  const { error } = await createAdminClient().auth.admin.updateUserById(target.id, { ban_duration: BAN_DURATION });
  if (error) throw new Error(`Failed to ban the auth user: ${error.message}`);
  return { ok: true };
}

/**
 * Unblocks a User. Supabase's ban is lifted first, so a failure leaves
 * them still blocked rather than half let in.
 */
export async function unblockUser(userId: string, admin: Pick<User, "id">): Promise<BlockResult> {
  const loaded = await loadManagedUser(userId, admin);
  if (!loaded.ok) return loaded;
  const target = loaded.user;

  const { error } = await createAdminClient().auth.admin.updateUserById(target.id, { ban_duration: "none" });
  if (error) throw new Error(`Failed to lift the auth user's ban: ${error.message}`);
  if (target.blockedAt) {
    await prisma.user.update({ where: { id: target.id }, data: { blockedAt: null } });
  }
  return { ok: true };
}
