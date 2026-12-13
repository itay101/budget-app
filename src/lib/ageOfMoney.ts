import { addMonths, parseBudgetMonth } from "@/lib/budgetMonth";

/**
 * Age of Money (#246): how many days, on average, a dollar sat in the
 * budget's cash accounts before it was spent. Money is spent oldest first:
 * each cash outflow uses up the earliest cash inflows not yet spent, and
 * the outflow's age is the days between those inflows and the outflow,
 * weighted by how much of each it used. Age of Money on a day is the
 * plain average age of the last {@link AGE_OF_MONEY_OUTFLOWS} outflows up
 * to that day; with fewer than that it isn't shown yet.
 *
 * Amounts are integer milliunits (AGENTS.md). Ages are whole days, rounded
 * only for display; they're never added back into an amount.
 */

/** How many recent cash outflows the average covers. */
export const AGE_OF_MONEY_OUTFLOWS = 10;

/** One cash inflow (positive) or outflow (negative), in milliunits. */
export type CashFlow = { date: Date; amount: number };

/** A cash outflow and how old, in days, the money it spent was. */
export type OutflowAge = { date: Date; ageDays: number };

const DAY_MS = 86_400_000;

/** The calendar day a date falls on, counted in whole days (UTC, like every budget date). */
function dayNumber(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

/**
 * Each cash outflow's age, oldest outflow first. Flows are taken in date
 * order, inflows before outflows on the same day, so money that comes in
 * and goes out on one day is 0 days old. The part of an outflow that no
 * earlier inflow covers (money that was there before the first recorded
 * inflow, a Starting Balance, say) has no age and doesn't count toward
 * it; an outflow with nothing covered gets no age at all.
 */
export function outflowAges(flows: CashFlow[]): OutflowAge[] {
  const ordered = flows
    .filter((flow) => flow.amount !== 0)
    .map((flow, index) => ({ ...flow, index }))
    .sort(
      (a, b) =>
        dayNumber(a.date) - dayNumber(b.date) ||
        Number(b.amount > 0) - Number(a.amount > 0) ||
        a.index - b.index,
    );

  // Unspent inflows, oldest first. `head` skips the ones already used up.
  const unspent: { day: number; left: number }[] = [];
  let head = 0;
  const ages: OutflowAge[] = [];

  for (const flow of ordered) {
    const day = dayNumber(flow.date);
    if (flow.amount > 0) {
      unspent.push({ day, left: flow.amount });
      continue;
    }
    let toSpend = -flow.amount;
    let covered = 0;
    let weightedDays = 0;
    while (toSpend > 0 && head < unspent.length) {
      const oldest = unspent[head];
      const used = Math.min(oldest.left, toSpend);
      oldest.left -= used;
      toSpend -= used;
      covered += used;
      weightedDays += used * (day - oldest.day);
      if (oldest.left === 0) head += 1;
    }
    if (covered > 0) ages.push({ date: flow.date, ageDays: weightedDays / covered });
  }
  return ages;
}

/**
 * Age of Money just before `before`: the average age of the last
 * {@link AGE_OF_MONEY_OUTFLOWS} aged outflows dated earlier, or null when
 * there aren't that many yet. `ages` must be in date order, as
 * {@link outflowAges} returns them.
 */
export function ageOfMoneyBefore(ages: OutflowAge[], before: Date): number | null {
  let end = 0;
  while (end < ages.length && ages[end].date < before) end += 1;
  if (end < AGE_OF_MONEY_OUTFLOWS) return null;
  const recent = ages.slice(end - AGE_OF_MONEY_OUTFLOWS, end);
  return recent.reduce((sum, age) => sum + age.ageDays, 0) / AGE_OF_MONEY_OUTFLOWS;
}

export type AgeOfMoneyReport = {
  /** The range's months, as "YYYY-MM" keys. */
  months: string[];
  /** Age of Money in days at the end of each month, or null before there's enough to tell. */
  ages: (number | null)[];
  /** How many aged cash outflows fall in each month. */
  outflows: number[];
  /** Age of Money at the start of the range, or null. */
  startingAge: number | null;
  /** Age of Money at the end of the range, or null. */
  currentAge: number | null;
  /** Aged cash outflows up to the end of the range, so the empty state can say how many there are. */
  totalOutflows: number;
};

/**
 * The report for a month range. `flows` is every cash flow up to the end
 * of the range, not just the range's own, since the money spent in the
 * range may have come in long before it.
 */
export function buildAgeOfMoneyReport({ months, flows }: { months: string[]; flows: CashFlow[] }): AgeOfMoneyReport {
  const ages = outflowAges(flows);
  const starts = months.map((month) => parseBudgetMonth(month)!);
  const ends = starts.map((start) => addMonths(start, 1));
  const end = ends.length > 0 ? ends[ends.length - 1] : null;

  const monthAges = ends.map((monthEnd) => ageOfMoneyBefore(ages, monthEnd));
  const outflows = starts.map(
    (start, i) => ages.filter((age) => age.date >= start && age.date < ends[i]).length,
  );

  return {
    months,
    ages: monthAges,
    outflows,
    startingAge: starts.length > 0 ? ageOfMoneyBefore(ages, starts[0]) : null,
    currentAge: monthAges.length > 0 ? monthAges[monthAges.length - 1] : null,
    totalOutflows: end ? ages.filter((age) => age.date < end).length : 0,
  };
}
