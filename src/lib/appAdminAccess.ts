import { notFound } from "next/navigation";
import type { User } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { isAppAdminEmail } from "@/lib/appAdmin";

/**
 * The signed-in User, when they are the App Admin (ADR 0026); anyone else
 * gets a plain 404, so the Invites page and its actions don't even show
 * that they exist.
 */
export async function requireAppAdmin(): Promise<User> {
  const user = await getCurrentUser();
  if (!isAppAdminEmail(user.email)) notFound();
  return user;
}
