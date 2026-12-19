import { useTranslations } from "next-intl";
import { AGE_OF_MONEY_OUTFLOWS, type AgeOfMoneyReport } from "@/lib/ageOfMoney";
import { Card, MonthTableHead, STAT_GRID, StatTile, TABLE_CELL, useMonthFormat, ScrollableTable } from "@/components/reflect/ReportParts";
import { AgeOfMoneyChart, useDaysLabel } from "@/components/reflect/AgeOfMoneyChart";

/** Green when money got older (more of a buffer), red when younger. */
function signClass(days: number): string {
  const whole = Math.round(days);
  return whole > 0 ? "text-success" : whole < 0 ? "text-danger" : "text-neutral-800";
}

function Summary({ report }: { report: AgeOfMoneyReport }) {
  const last = report.months.length - 1;
  const change =
    report.currentAge !== null && report.startingAge !== null ? report.currentAge - report.startingAge : null;
  const t = useTranslations("reflect");
  const format = useMonthFormat();
  const daysLabel = useDaysLabel();
  return (
    <dl className={`${STAT_GRID} sm:grid-cols-3`}>
      <StatTile
        label={t("ageOfMoney.title")}
        value={report.currentAge === null ? "—" : daysLabel(report.currentAge)}
        note={last < 0 ? undefined : t("endOf", { month: format.short(report.months[last]) })}
      />
      <StatTile
        label={t("change")}
        value={change === null ? "—" : daysLabel(change, { signed: true })}
        valueClassName={change === null ? "text-neutral-800" : signClass(change)}
        note={report.months.length === 0 ? undefined : t("sinceStartOf", { month: format.short(report.months[0]) })}
      />
      <StatTile
        label={t("ageOfMoney.cashOutflows")}
        value={String(report.outflows.reduce((sum, n) => sum + n, 0))}
        note={t("ageOfMoney.inRange")}
      />
    </dl>
  );
}

const cell = TABLE_CELL;

/** Age of Money and the cash outflows behind it, month by month. */
function MonthTable({ report }: { report: AgeOfMoneyReport }) {
  const t = useTranslations("reflect");
  const daysLabel = useDaysLabel();
  return (
    <Card id="age-of-money-table" title={t("table.byMonth")} subtitle={t("ageOfMoney.tableSubtitle")}>
      <ScrollableTable labelledBy="age-of-money-table">
        <table className="min-w-full text-small text-neutral-800">
          <MonthTableHead months={report.months} label={t("ageOfMoney.measure")} summaries={[]} />
          <tbody className="border-t border-neutral-200">
            <tr className="font-medium">
              <th scope="row" className="sticky start-0 bg-neutral-0 px-300 py-100 text-start whitespace-nowrap">
                {t("ageOfMoney.title")}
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
                {t("ageOfMoney.cashOutflows")}
              </th>
              {report.outflows.map((count, i) => (
                <td key={i} className={cell}>
                  {count}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </ScrollableTable>
    </Card>
  );
}

/**
 * Age of Money (#246): how long money sat in the budget's cash accounts
 * before it was spent, averaged over the last ten cash outflows at the
 * end of each month.
 */
export function AgeOfMoneyReportView({ report }: { report: AgeOfMoneyReport }) {
  const t = useTranslations("reflect.ageOfMoney");
  if (report.ages.every((age) => age === null)) {
    return (
      <div className="space-y-300">
        <Summary report={report} />
        <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-100 px-300 py-400 text-center">
          <p className="text-body text-neutral-600">
            {t("notEnough", { needed: AGE_OF_MONEY_OUTFLOWS, count: report.totalOutflows })}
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
        title={t("trendTitle")}
        subtitle={t("trendSubtitle", { count: AGE_OF_MONEY_OUTFLOWS })}
      >
        <AgeOfMoneyChart months={report.months} ages={report.ages} />
      </Card>
      <MonthTable report={report} />
    </div>
  );
}
