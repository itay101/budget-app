import type { ScheduleFrequency } from "@prisma/client";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

/**
 * Occurrence math for Scheduled Transactions (#243 / ADR 0015). Pure and
 * UTC-only: every date here is a UTC midnight, the same instant a
 * transaction's `date` is stored at, so the server's time zone never
 * shifts an occurrence.
 *
 * Every occurrence is counted from the schedule's anchor (the date it was
 * set to start on), never from the previous occurrence, so a clamped
 * month doesn't lose the day: a monthly schedule anchored on Jan 31 runs
 * Jan 31 → Feb 28 → Mar 31.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The most occurrences one entry pass enters for a single schedule — a
 * guard against a runaway loop (a daily schedule unopened for years), not
 * a limit anyone should reach. */
export const MAX_DUE_OCCURRENCES = 1000;

/** How far ahead a new schedule's first date may be (YNAB's limit). */
const MAX_YEARS_AHEAD = 5;

export const SCHEDULE_FREQUENCIES: { value: ScheduleFrequency; label: string }[] = [
  { value: "ONCE", label: "Once" },
  { value: "DAILY", label: "Daily" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "EVERY_OTHER_WEEK", label: "Every other week" },
  { value: "TWICE_A_MONTH", label: "Twice a month" },
  { value: "EVERY_FOUR_WEEKS", label: "Every 4 weeks" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "EVERY_OTHER_MONTH", label: "Every other month" },
  { value: "EVERY_THREE_MONTHS", label: "Every 3 months" },
  { value: "EVERY_FOUR_MONTHS", label: "Every 4 months" },
  { value: "TWICE_A_YEAR", label: "Twice a year" },
  { value: "YEARLY", label: "Yearly" },
  { value: "EVERY_OTHER_YEAR", label: "Every other year" },
];

const DAY_STEPS: Partial<Record<ScheduleFrequency, number>> = {
  DAILY: 1,
  WEEKLY: 7,
  EVERY_OTHER_WEEK: 14,
  EVERY_FOUR_WEEKS: 28,
};

const MONTH_STEPS: Partial<Record<ScheduleFrequency, number>> = {
  MONTHLY: 1,
  EVERY_OTHER_MONTH: 2,
  EVERY_THREE_MONTHS: 3,
  EVERY_FOUR_MONTHS: 4,
  TWICE_A_YEAR: 6,
  YEARLY: 12,
  EVERY_OTHER_YEAR: 24,
};

/** `value` as a ScheduleFrequency, or null when it isn't one. */
export function parseScheduleFrequency(value: unknown): ScheduleFrequency | null {
  return SCHEDULE_FREQUENCIES.some((f) => f.value === value)
    ? (value as ScheduleFrequency)
    : null;
}

export function frequencyLabel(frequency: ScheduleFrequency): string {
  return SCHEDULE_FREQUENCIES.find((f) => f.value === frequency)?.label ?? frequency;
}

/** Today's date as a UTC midnight. */
export function todayUTC(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** A `YYYY-MM-DD` string as a UTC midnight, or null when malformed. */
export function parseISODateUTC(input: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === input ? date : null;
}

/** Day `day` of a month, clamped to that month's last day. `monthIndex`
 * may run past 11 (or below 0); it rolls into the year. */
function clampedDay(year: number, monthIndex: number, day: number): Date {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay)));
}

function monthsBetween(from: Date, to: Date): number {
  return (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
}

function nextByDays(anchor: Date, step: number, after: Date): Date {
  if (after < anchor) return anchor;
  const stepMs = step * DAY_MS;
  const n = Math.floor((after.getTime() - anchor.getTime()) / stepMs) + 1;
  return new Date(anchor.getTime() + n * stepMs);
}

function nextByMonths(anchor: Date, step: number, after: Date): Date {
  const day = anchor.getUTCDate();
  let k = Math.max(0, Math.floor(monthsBetween(anchor, after) / step));
  for (;;) {
    const candidate = clampedDay(anchor.getUTCFullYear(), anchor.getUTCMonth() + k * step, day);
    if (candidate > after) return candidate;
    k += 1;
  }
}

/** The two days of the month a Twice a month schedule falls on: the
 * anchor's day and the day 15 away from it inside the month (1st → 1st &
 * 16th, 15th → 15th & 30th, 31st → 16th & 31st). */
export function twiceAMonthDays(anchor: Date): [number, number] {
  const day = anchor.getUTCDate();
  return day <= 15 ? [day, day + 15] : [day - 15, day];
}

function nextTwiceAMonth(anchor: Date, after: Date): Date {
  // Both days in `from`'s month and the next: if this month's two have
  // passed, next month's first is the answer.
  const from = after < anchor ? anchor : after;
  const floor = Math.max(after.getTime(), anchor.getTime() - 1);
  const candidates = [0, 1].flatMap((offset) =>
    twiceAMonthDays(anchor).map((day) =>
      clampedDay(from.getUTCFullYear(), from.getUTCMonth() + offset, day),
    ),
  );
  return candidates.find((c) => c.getTime() > floor) as Date;
}

/**
 * The first occurrence strictly after `after`, for a schedule anchored on
 * `anchor`. Null for a Once schedule, whose only occurrence is its anchor.
 */
export function occurrenceAfter(
  anchor: Date,
  frequency: ScheduleFrequency,
  after: Date,
): Date | null {
  if (frequency === "ONCE") return null;
  const daySteps = DAY_STEPS[frequency];
  if (daySteps) return nextByDays(anchor, daySteps, after);
  const monthSteps = MONTH_STEPS[frequency];
  if (monthSteps) return nextByMonths(anchor, monthSteps, after);
  return nextTwiceAMonth(anchor, after);
}

/**
 * The occurrences due on or before `today`, starting from the schedule's
 * stored `nextDate`, oldest first, and the next date to store once they're
 * entered (null when a Once schedule is used up).
 */
export function dueOccurrences(
  schedule: { anchorDate: Date; frequency: ScheduleFrequency; nextDate: Date },
  today: Date,
): { due: Date[]; next: Date | null } {
  const due: Date[] = [];
  let next: Date | null = schedule.nextDate;
  while (next && next <= today && due.length < MAX_DUE_OCCURRENCES) {
    due.push(next);
    next = occurrenceAfter(schedule.anchorDate, schedule.frequency, next);
  }
  return { due, next };
}

/** Why a new schedule can't start on `date`, or null when it can: not
 * before today, and at most MAX_YEARS_AHEAD years ahead. */
export function firstDateError(date: Date, today: Date): UserErrorInfo | null {
  if (date < today) return { key: "scheduleStartsInPast" };
  const limit = clampedDay(today.getUTCFullYear() + MAX_YEARS_AHEAD, today.getUTCMonth(), today.getUTCDate());
  if (date > limit) return { key: "scheduleTooFarAhead", values: { years: MAX_YEARS_AHEAD } };
  return null;
}
