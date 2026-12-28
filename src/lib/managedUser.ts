import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

export type ManagedUser = Pick<User, "id" | "email" | "deactivatedAt" | "blockedAt">;

/**
 * The User a Manage page action (#358) is about to act on, or why the App
 * Admin can't: a User that doesn't exist, the App Admin's own account
 * (they act on it through their own settings, not here) unless the action
 * allows it (`allowSelf`, for starting over, which loses nothing), or an
 * account that was already removed. The caller must already have checked
 * that `admin` is the App Admin.
 */
export async function loadManagedUser(
  userId: string,
  admin: Pick<User, "id">,
  { allowSelf = false }: { allowSelf?: boolean } = {},
): Promise<{ ok: true; user: ManagedUser } | { ok: false; error: UserErrorInfo }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, deactivatedAt: true, blockedAt: true },
  });
  if (!user) return { ok: false, error: { key: "userGone" } };
  if (user.id === admin.id && !allowSelf) return { ok: false, error: { key: "cantManageYourself" } };
  if (user.deactivatedAt) return { ok: false, error: { key: "userRemoved", values: { email: user.email } } };
  return { ok: true, user };
}
