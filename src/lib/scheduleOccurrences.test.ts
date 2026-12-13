import type { ScheduleFrequency } from "@prisma/client";
import {
  dueOccurrences,
  firstDateError,
  frequencyLabel,
  MAX_DUE_OCCURRENCES,
  occurrenceAfter,
  parseISODateUTC,
  parseScheduleFrequency,
  SCHEDULE_FREQUENCIES,
  todayUTC,
  twiceAMonthDays,
} from "@/lib/scheduleOccurrences";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

/** The first `count` occurrences after the anchor. */
function series(anchor: string, frequency: ScheduleFrequency, count: number): string[] {
  const out: string[] = [];
  let current = d(anchor);
  for (let i = 0; i < count; i++) {
    const next = occurrenceAfter(d(anchor), frequency, current);
    if (!next) break;
    out.push(iso(next)!);
    current = next;
  }
  return out;
}

describe("occurrenceAfter (#243)", () => {
  it.each<[ScheduleFrequency, string[]]>([
    ["DAILY", ["2026-01-02", "2026-01-03", "2026-01-04"]],
    ["WEEKLY", ["2026-01-08", "2026-01-15", "2026-01-22"]],
    ["EVERY_OTHER_WEEK", ["2026-01-15", "2026-01-29", "2026-02-12"]],
    ["EVERY_FOUR_WEEKS", ["2026-01-29", "2026-02-26", "2026-03-26"]],
    ["MONTHLY", ["2026-02-01", "2026-03-01", "2026-04-01"]],
    ["EVERY_OTHER_MONTH", ["2026-03-01", "2026-05-01", "2026-07-01"]],
    ["EVERY_THREE_MONTHS", ["2026-04-01", "2026-07-01", "2026-10-01"]],
    ["EVERY_FOUR_MONTHS", ["2026-05-01", "2026-09-01", "2027-01-01"]],
    ["TWICE_A_YEAR", ["2026-07-01", "2027-01-01", "2027-07-01"]],
    ["YEARLY", ["2027-01-01", "2028-01-01", "2029-01-01"]],
    ["EVERY_OTHER_YEAR", ["2028-01-01", "2030-01-01", "2032-01-01"]],
    ["TWICE_A_MONTH", ["2026-01-16", "2026-02-01", "2026-02-16"]],
  ])("%s from Jan 1 2026", (frequency, expected) => {
    expect(series("2026-01-01", frequency, 3)).toEqual(expected);
  });

  it("returns null for Once", () => {
    expect(occurrenceAfter(d("2026-01-01"), "ONCE", d("2026-01-01"))).toBeNull();
  });

  it("returns the anchor itself for any date before it", () => {
    expect(iso(occurrenceAfter(d("2026-03-10"), "WEEKLY", d("2026-01-01")))).toBe("2026-03-10");
    expect(iso(occurrenceAfter(d("2026-03-10"), "MONTHLY", d("2026-01-01")))).toBe("2026-03-10");
    expect(iso(occurrenceAfter(d("2026-03-10"), "TWICE_A_MONTH", d("2026-01-01")))).toBe("2026-03-10");
  });

  it("clamps month ends without losing the anchor day (Jan 31 → Feb 28 → Mar 31)", () => {
    expect(series("2026-01-31", "MONTHLY", 4)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
    ]);
  });

  it("lands on Feb 29 in a leap year and Feb 28 otherwise", () => {
    expect(series("2024-02-29", "YEARLY", 4)).toEqual([
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
    expect(series("2027-01-31", "MONTHLY", 1)).toEqual(["2027-02-28"]);
    expect(series("2028-01-31", "MONTHLY", 1)).toEqual(["2028-02-29"]);
  });

  it("finds the next occurrence from any date, not only the previous one", () => {
    expect(iso(occurrenceAfter(d("2026-01-31"), "MONTHLY", d("2026-03-15")))).toBe("2026-03-31");
    expect(iso(occurrenceAfter(d("2026-01-01"), "WEEKLY", d("2026-01-10")))).toBe("2026-01-15");
  });
});

describe("Twice a month (#243)", () => {
  it.each<[string, [number, number]]>([
    ["2026-01-01", [1, 16]],
    ["2026-01-15", [15, 30]],
    ["2026-01-16", [1, 16]],
    ["2026-01-31", [16, 31]],
  ])("anchored on %s falls on %j", (anchor, days) => {
    expect(twiceAMonthDays(d(anchor))).toEqual(days);
  });

  it("clamps the later day to the month's end", () => {
    expect(series("2026-01-15", "TWICE_A_MONTH", 4)).toEqual([
      "2026-01-30",
      "2026-02-15",
      "2026-02-28",
      "2026-03-15",
    ]);
    expect(series("2026-01-31", "TWICE_A_MONTH", 3)).toEqual(["2026-02-16", "2026-02-28", "2026-03-16"]);
  });

  it("never returns a day before the anchor in its first month", () => {
    expect(iso(occurrenceAfter(d("2026-01-20"), "TWICE_A_MONTH", d("2026-01-19")))).toBe("2026-01-20");
    expect(series("2026-01-20", "TWICE_A_MONTH", 2)).toEqual(["2026-02-05", "2026-02-20"]);
  });
});

describe("dueOccurrences (#243)", () => {
  it("lists every missed occurrence up to today, oldest first, and the next to store", () => {
    const result = dueOccurrences(
      { anchorDate: d("2026-11-14"), frequency: "WEEKLY", nextDate: d("2026-11-14") },
      d("2026-12-05"),
    );
    expect(result.due.map(iso)).toEqual(["2026-11-14", "2026-11-21", "2026-11-28", "2026-12-05"]);
    expect(iso(result.next)).toBe("2026-12-12");
  });

  it("is empty when the next date is after today", () => {
    const result = dueOccurrences(
      { anchorDate: d("2026-12-01"), frequency: "MONTHLY", nextDate: d("2026-12-06") },
      d("2026-12-05"),
    );
    expect(result).toEqual({ due: [], next: d("2026-12-06") });
  });

  it("uses up a Once schedule", () => {
    const result = dueOccurrences(
      { anchorDate: d("2026-12-05"), frequency: "ONCE", nextDate: d("2026-12-05") },
      d("2026-12-05"),
    );
    expect(result.due.map(iso)).toEqual(["2026-12-05"]);
    expect(result.next).toBeNull();
  });

  it("stops at MAX_DUE_OCCURRENCES", () => {
    const result = dueOccurrences(
      { anchorDate: d("2000-01-01"), frequency: "DAILY", nextDate: d("2000-01-01") },
      d("2026-12-05"),
    );
    expect(result.due).toHaveLength(MAX_DUE_OCCURRENCES);
    expect(result.next).not.toBeNull();
  });
});

describe("firstDateError (#243)", () => {
  const today = d("2026-12-05");
  it("allows today up to five years ahead", () => {
    expect(firstDateError(today, today)).toBeNull();
    expect(firstDateError(d("2031-12-05"), today)).toBeNull();
  });
  it("refuses the past and beyond five years", () => {
    expect(firstDateError(d("2026-12-04"), today)).toEqual({ key: "scheduleStartsInPast" });
    expect(firstDateError(d("2031-12-06"), today)).toEqual({
      key: "scheduleTooFarAhead",
      values: { years: 5 },
    });
  });
});

describe("parsing and labels (#243)", () => {
  it("parses a frequency or returns null", () => {
    expect(parseScheduleFrequency("MONTHLY")).toBe("MONTHLY");
    expect(parseScheduleFrequency("FORTNIGHTLY")).toBeNull();
    expect(parseScheduleFrequency(null)).toBeNull();
  });

  it("labels every frequency", () => {
    expect(SCHEDULE_FREQUENCIES).toHaveLength(13);
    expect(frequencyLabel("EVERY_FOUR_WEEKS")).toBe("Every 4 weeks");
  });

  it("parses a YYYY-MM-DD date as UTC midnight and rejects impossible dates", () => {
    expect(parseISODateUTC("2026-02-28")).toEqual(d("2026-02-28"));
    expect(parseISODateUTC("2026-02-30")).toBeNull();
    expect(parseISODateUTC("Feb 1")).toBeNull();
  });

  it("todayUTC truncates to the UTC day", () => {
    expect(todayUTC(new Date("2026-12-05T23:59:00-05:00"))).toEqual(d("2026-12-06"));
  });
});
