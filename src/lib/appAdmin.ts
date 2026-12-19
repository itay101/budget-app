/**
 * The App Admin (ADR 0026, CONTEXT.md): the one app-level role, whose only
 * power is sending App Invites. It is not a role inside any Budget and
 * gives no view of anyone's Budget. The app recognises the App Admin by
 * email, listed in the APP_ADMIN_EMAILS environment setting (comma
 * separated), rather than by a database role.
 */
export function isAppAdminEmail(
  email: string | null | undefined,
  setting: string | undefined = process.env.APP_ADMIN_EMAILS,
): boolean {
  if (!email || !setting) return false;
  const wanted = email.trim().toLowerCase();
  return setting
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .some((entry) => entry !== "" && entry === wanted);
}
