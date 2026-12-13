import { AGE_OF_MONEY_OUTFLOWS, type AgeOfMoneyReport } from "@/lib/ageOfMoney";
import { Card, MonthTableHead, StatTile, TABLE_CELL, shortMonth } from "@/components/reflect/ReportParts";
import { AgeOfMoneyChart, daysLabel, formatDays } from "@/components/reflect/AgeOfMoneyChart";

/**
 * A change in days with its sign: "+4 days", "-2 days", "0 days", in a
 * left-to-right isolate so the sign stays in front of the number in Hebrew.
 */
function signedDays(days: number): string {
  const whole = Math.round(days);
  return `\u2066${whole > 0 ? "+" : ""}${formatDays(whole)}\u2069`;
}

/** Green when money got older (more of a buffer), red when younger. */
function signClass(days: number): string {
  const whole = Math.round(days);
  return whole > 0 ? "text-success" : whole < 0 ? "text-danger" : "text-neutral-800";
}

function Summary({ report }: { report: AgeOfMoneyReport }) {
  const last = report.months.length - 1;
  const change =
    report.currentAge !== null && report.startingAge !== null ? report.currentAge - report.startingAge : null;
  return (
    <dl className="grid grid-cols-1 gap-200 sm:grid-cols-3">
      <StatTile
        label="Age of Money"
        value={report.currentAge === null ? "—" : daysLabel(report.currentAge)}
        note={last < 0 ? undefined : `End of ${shortMonth(report.months[last])}`}
      />
      <StatTile
        label="Change"
        value={change === null ? "—" : signedDays(change)}
        valueClassName={change === null ? "text-neutral-800" : signClass(change)}
        note={report.months.length === 0 ? undefined : `Since the start of ${shortMonth(report.months[0])}`}
      />
      <StatTile
        label="Cash outflows"
        value={String(report.outflows.reduce((sum, n) => sum + n, 0))}
        note="In the range"
      />
    </dl>
  );
}

const cell = TABLE_CELL;

/** Age of Money and the cash outflows behind it, month by month. */
function MonthTable({ report }: { report: AgeOfMoneyReport }) {
  return (
    <Card id="age-of-money-table" title="By month" subtitle="Age of Money at the end of each month">
      <div className="overflow-x-auto border-t border-neutral-200">
        <table className="min-w-full text-small text-neutral-800">
          <MonthTableHead months={report.months} label="Measure" summaries={[]} />
          <tbody className="border-t border-neutral-200">
            <tr className="font-medium">
              <th scope="row" className="sticky start-0 bg-neutral-0 px-300 py-100 text-start whitespace-nowrap">
                Age of Money
              </th>
              {report.ages.map((age, i) => (
                <td key={i} className={cell}>
                  {age === null ? "—" : daysLabel(age)}
                </td>
              ))}
            </tr>
            <tr className="text-neutral-600">
              <th
                scope="row"
                className="sticky start-0 bg-neutral-0 py-100 ps-300 pe-200 text-start font-normal whitespace-nowrap"
              >
                Cash outflows
              </th>
              {report.outflows.map((count, i) => (
                <td key={i} className={cell}>
                  {count}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * Age of Money (#246): how long money sat in the budget's cash accounts
 * before it was spent, averaged over the last ten cash outflows at the
 * end of each month.
 */
export function AgeOfMoneyReportView({ report }: { report: AgeOfMoneyReport }) {
  if (report.ages.every((age) => age === null)) {
    return (
      <div className="space-y-300">
        <Summary report={report} />
        <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-100 px-300 py-400 text-center">
          <p className="text-body text-neutral-600">
            Age of Money needs at least {AGE_OF_MONEY_OUTFLOWS} cash outflows. There{" "}
            {report.totalOutflows === 1 ? "is 1" : `are ${report.totalOutflows}`} so far.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-300">
      <Summary report={report} />
      <Card
        id="age-of-money-trend"
        title="Age of Money by month"
        subtitle={`Average age of the last ${AGE_OF_MONEY_OUTFLOWS} cash outflows`}
      >
        <AgeOfMoneyChart months={report.months} ages={report.ages} />
      </Card>
      <MonthTable report={report} />
    </div>
  );
}
