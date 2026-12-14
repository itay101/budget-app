/**
 * Import Match (#272 / ADR 0019): pairs each imported row with at most one
 * transaction the user already entered in the same Account. Pure, so File
 * Import today and bank sync later share one rule whatever the rows' source.
 */

/** How far apart (in days) an imported row's date and a candidate's may be. */
export const MATCH_WINDOW_DAYS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

export type MatchRow = {
  /** ISO "yyyy-mm-dd". */
  date: string;
  /** Milliunits, sign included. */
  amount: number;
};

export type MatchCandidate = {
  id: string;
  /** ISO "yyyy-mm-dd". */
  date: string;
  /** Milliunits, sign included. */
  amount: number;
  /** Breaks a tie between candidates on the same date: earlier wins. */
  createdAt: Date;
};

function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / DAY_MS);
}

/** Whether `a` is a better match than `b` for a row on `rowDay`. */
function isBetter(
  rowDay: number,
  a: MatchCandidate & { day: number },
  b: MatchCandidate & { day: number },
): boolean {
  const distanceA = Math.abs(a.day - rowDay);
  const distanceB = Math.abs(b.day - rowDay);
  if (distanceA !== distanceB) return distanceA < distanceB;
  if (a.day !== b.day) return a.day < b.day;
  return a.createdAt.getTime() < b.createdAt.getTime();
}

/**
 * For each row, in order, the id of the candidate it matches, or null.
 * A match needs the same amount and dates at most MATCH_WINDOW_DAYS apart.
 * Among several, the closest date wins, then the earlier date, then the
 * earlier-created candidate. Each candidate is used at most once.
 *
 * Callers pass only eligible candidates (ADR 0019: top-level, Uncleared,
 * never imported, not already matched, in the same Account).
 */
export function matchImportRows(
  rows: readonly MatchRow[],
  candidates: readonly MatchCandidate[],
): (string | null)[] {
  const pool = candidates.map((c) => ({ ...c, day: dayNumber(c.date) }));
  const used = new Set<string>();

  return rows.map((row) => {
    const rowDay = dayNumber(row.date);
    let best: (typeof pool)[number] | null = null;
    for (const candidate of pool) {
      if (used.has(candidate.id)) continue;
      if (candidate.amount !== row.amount) continue;
      if (Math.abs(candidate.day - rowDay) > MATCH_WINDOW_DAYS) continue;
      if (!best || isBetter(rowDay, candidate, best)) best = candidate;
    }
    if (!best) return null;
    used.add(best.id);
    return best.id;
  });
}
