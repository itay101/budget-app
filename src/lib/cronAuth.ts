import { timingSafeEqual } from "node:crypto";

/**
 * Whether a request to one of the /api/cron/* routes may run.
 *
 * Vercel Cron sends the project's CRON_SECRET as a bearer token on every
 * cron-invoked request. Only a request carrying it may run. Without a
 * CRON_SECRET set, every request is refused: these routes are public URLs,
 * and an unset secret must not leave them open to anyone (#309).
 */
export function isAuthorizedCronRequest(
  request: Request,
  cronSecret: string | undefined = process.env.CRON_SECRET,
): boolean {
  if (!cronSecret) return false;
  const expected = Buffer.from(`Bearer ${cronSecret}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
