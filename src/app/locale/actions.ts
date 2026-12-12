"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS } from "@/lib/locale";

/**
 * Saves the signed-in User's UI language (#199, ADR 0018) and switches
 * this browser to it. A per-user preference like setDefaultBudget, so it
 * writes no AuditEntry. Revalidating the root layout re-renders <html>
 * with the new `lang`/`dir`.
 */
export async function setLocale(formData: FormData) {
  const locale = formData.get("locale");
  if (!isLocale(locale)) return;

  const user = await getCurrentUser();
  await prisma.user.update({ where: { id: user.id }, data: { locale } });
  (await cookies()).set(LOCALE_COOKIE, locale, LOCALE_COOKIE_OPTIONS);
  revalidatePath("/", "layout");
}
