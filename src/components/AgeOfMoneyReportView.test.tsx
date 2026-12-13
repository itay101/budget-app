/**
 * AgeOfMoneyReportView has no client state, so a static render is
 * enough to check its markup.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { AgeOfMoneyReportView } from "@/components/AgeOfMoneyReportView";
import { dayTicks, useDaysLabel } from "@/components/reflect/AgeOfMoneyChart";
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
    expect(html).toContain(">\u206615\u2069 days<");
    // December's last ten are Nov 13–20 (12 to 19 days) and Dec 1–2 (30, 31): 18.5, shown as 19.
    expect(html).toContain(">\u206619\u2069 days<");
    expect(html).toContain(">Cash outflows<");
    expect(html).toContain(">12<");
    // There was no Age of Money before November, so there's no change to show.
    expect(html).toContain(">—<");
  });

  it("shows the sign of a change inside a left-to-right isolate", () => {
    const report = buildAgeOfMoneyReport({ months: ["2026-12"], flows });
    const html = renderToStaticMarkup(<AgeOfMoneyReportView report={report} />);
    expect(html).toContain("\u2066+4\u2069 days");
  });

  it("says how many outflows there are while there are fewer than ten", () => {
    const report = buildAgeOfMoneyReport({ months: ["2026-11"], flows: flows.slice(0, 4) });
    const html = renderToStaticMarkup(<AgeOfMoneyReportView report={report} />);
    expect(html).toContain("Age of Money needs at least 10 cash outflows. There are 3 so far.");
    expect(html).not.toContain("Age of Money by month");
  });
});

function DaysLabel({ days, signed }: { days: number; signed?: boolean }) {
  return <>{useDaysLabel()(days, { signed })}</>;
}

const daysLabel = (days: number, signed?: boolean) => renderToStaticMarkup(<DaysLabel days={days} signed={signed} />);

describe("useDaysLabel and dayTicks", () => {
  // The number sits in a left-to-right isolate, so a sign stays in front of it on a Hebrew page.
  it("rounds to whole days and says day for one", () => {
    expect(daysLabel(0.6)).toBe("\u20661\u2069 day");
    expect(daysLabel(14.5)).toBe("\u206615\u2069 days");
    expect(daysLabel(0)).toBe("\u20660\u2069 days");
  });

  it("signs a change only when asked, and a negative one says day for one too", () => {
    expect(daysLabel(4, true)).toBe("\u2066+4\u2069 days");
    expect(daysLabel(4)).toBe("\u20664\u2069 days");
    expect(daysLabel(-1, true)).toBe("\u2066-1\u2069 day");
    expect(daysLabel(0, true)).toBe("\u20660\u2069 days");
  });

  it("puts round day ticks over the highest age", () => {
    expect(dayTicks(0)).toEqual([0]);
    expect(dayTicks(23.2)).toEqual([0, 10, 20, 30]);
  });
});
