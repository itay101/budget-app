import { prisma } from "@/lib/prisma";
import { tooManyRequests } from "@/lib/api/errors";

/** How many requests one connected app may make in a clock hour (#285
 * pick 3, ADR 0024): the same allowance YNAB gives an access token. Reads
 * count too, so an assistant can't page through the whole budget in a
 * loop. */
export const API_REQUESTS_PER_HOUR = 200;

const HOUR_MS = 60 * 60 * 1000;

/** The start of the clock hour `now` falls in. */
export function windowStartOf(now: Date): Date {
  return new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
}

/** Seconds from `now` until the next clock hour, at least 1. */
export function secondsUntilNextWindow(now: Date): number {
  const next = windowStartOf(now).getTime() + HOUR_MS;
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/**
 * Counts one request against an API Grant's allowance for the current
 * hour, and refuses it with a 429 once the grant has made more than
 * API_REQUESTS_PER_HOUR. The count lives in Postgres (ApiRequestWindow), so
 * every serverless instance shares it; one upsert counts and reads it in a
 * single round trip. The first request of a new hour also deletes the
 * grant's older hours, so each grant keeps one row.
 */
export async function countApiRequest(grantId: string, now: Date = new Date()): Promise<void> {
  const windowStart = windowStartOf(now);
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "ApiRequestWindow" ("grantId", "windowStart", "count")
    VALUES (${grantId}, ${windowStart}, 1)
    ON CONFLICT ("grantId", "windowStart")
    DO UPDATE SET "count" = "ApiRequestWindow"."count" + 1
    RETURNING "count"`;
  const count = Number(rows[0]?.count ?? 1);

  if (count === 1) {
    await prisma.apiRequestWindow.deleteMany({ where: { grantId, windowStart: { lt: windowStart } } });
  }
  if (count > API_REQUESTS_PER_HOUR) {
    throw tooManyRequests(secondsUntilNextWindow(now));
  }
}
