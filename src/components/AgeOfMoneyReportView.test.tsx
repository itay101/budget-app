/**
 * AgeOfMoneyReportView has no hooks or client state, so a static render is
 * enough to check its markup.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { AgeOfMoneyReportView } from "@/components/AgeOfMoneyReportView";
import { daysLabel, dayTicks, formatDays } from "@/components/reflect/AgeOfMoneyChart";
import { buildAgeOfMoneyReport } from "@/lib/ageOfMoney";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

// Income on Nov 1; ten outflows Nov 11–20 (10 to 19 days old), then two in December.
const flows = [
  { date: day("2026-11-01"), amount: 1_000_000 },
  ...Array.from({ length: 10 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 11 + i)), amount: -1_000 })),
  { date: day("2026-12-01"), amount: -1_000 },
  { date: day("2026-12-02"), amount: -1_000 },
];

describe("AgeOfMoneyReportView", () => {
  it("shows Age of Money, its change and the month table", () => {
    const report = buildAgeOfMoneyReport({ months: ["2026-11", "2026-12"], flows });
    const html = renderToStaticMarkup(<AgeOfMoneyReportView report={report} />);
    expect(html).toContain(">Age of Money by month<");
    // November's last ten outflows are 10 to 19 days old: 14.5, shown as 15.
    expect(html).toContain(">\u206615 days\u2069<");
    // December's last ten are Nov 13–20 (12 to 19 days) and Dec 1–2 (30, 31): 18.5, shown as 19.
    expect(html).toContain(">\u206619 days\u2069<");
    expect(html).toContain(">Cash outflows<");
    expect(html).toContain(">12<");
    // There was no Age of Money before November, so there's no change to show.
    expect(html).toContain(">—<");
  });

  it("shows the sign of a change inside a left-to-right isolate", () => {
    const report = buildAgeOfMoneyReport({ months: ["2026-12"], flows });
    const html = renderToStaticMarkup(<AgeOfMoneyReportView report={report} />);
    expect(html).toContain("\u2066+4 days\u2069");
  });

  it("says how many outflows there are while there are fewer than ten", () => {
    const report = buildAgeOfMoneyReport({ months: ["2026-11"], flows: flows.slice(0, 4) });
    const html = renderToStaticMarkup(<AgeOfMoneyReportView report={report} />);
    expect(html).toContain("Age of Money needs at least 10 cash outflows. There are 3 so far.");
    expect(html).not.toContain("Age of Money by month");
  });
});

describe("formatDays and dayTicks", () => {
  it("rounds to whole days and says day for one", () => {
    expect(formatDays(0.6)).toBe("1 day");
    expect(formatDays(14.5)).toBe("15 days");
    expect(formatDays(0)).toBe("0 days");
    // Isolated so a right-to-left page doesn't show it as "days 6".
    expect(daysLabel(6)).toBe("\u20666 days\u2069");
  });

  it("puts round day ticks over the highest age", () => {
    expect(dayTicks(0)).toEqual([0]);
    expect(dayTicks(23.2)).toEqual([0, 10, 20, 30]);
  });
});
