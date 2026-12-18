import { useTranslations } from "next-intl";
import { formatMilliunits, formatMilliunitsLtr } from "@/lib/money";
import type { NetWorthAccount, NetWorthReport } from "@/lib/netWorthReport";
import { Card, MonthTableHead, StatTile, TABLE_CELL, useMonthFormat, ZERO_AMOUNT } from "@/components/reflect/ReportParts";
import { NetWorthChart, NetWorthLegend } from "@/components/reflect/NetWorthChart";

/** Green when it went up (or is above zero), red when down (or below). */
function signClass(value: number): string {
  return value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-neutral-800";
}

/** An amount with its sign, the plus kept inside the left-to-right isolate so it stays on the left in Hebrew. */
function signed(value: number, currency: string): string {
  return value > 0 ? `\u2066+${formatMilliunits(value, currency)}\u2069` : formatMilliunitsLtr(value, currency);
}

function Summary({ report, currency }: { report: NetWorthReport; currency: string }) {
  const last = report.months.length - 1;
  const at = (values: number[]) => (last < 0 ? 0 : values[last]);
  const t = useTranslations("reflect");
  const format = useMonthFormat();
  const asOf = last < 0 ? undefined : t("endOf", { month: format.short(report.months[last]) });
  const since = report.months.length === 0 ? undefined : t("sinceStartOf", { month: format.short(report.months[0]) });
  return (
    <dl className="grid grid-cols-1 gap-200 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile
        label={t("netWorth.netWorth")}
        value={formatMilliunitsLtr(at(report.netWorth), currency)}
        valueClassName={at(report.netWorth) < 0 ? "text-danger" : "text-neutral-800"}
        note={asOf}
      />
      <StatTile
        label={t("change")}
        value={signed(report.change, currency)}
        valueClassName={signClass(report.change)}
        note={since}
      />
      <StatTile label={t("netWorth.assets")} value={formatMilliunitsLtr(at(report.assets), currency)} note={asOf} />
      <StatTile label={t("netWorth.debts")} value={formatMilliunitsLtr(at(report.debts), currency)} note={asOf} />
    </dl>
  );
}

function Trend({ report, currency }: { report: NetWorthReport; currency: string }) {
  const t = useTranslations("reflect.netWorth");
  return (
    <Card
      id="net-worth-trend"
      title={t("trendTitle")}
      subtitle={t("trendSubtitle", { amount: signed(report.change, currency) })}
      aside={<NetWorthLegend />}
    >
      <NetWorthChart
        months={report.months}
        assets={report.assets}
        debts={report.debts}
        netWorth={report.netWorth}
        currency={currency}
      />
    </Card>
  );
}

const cell = TABLE_CELL;

/** Why an account's row is set apart: it isn't on the budget, or it's closed. */
function accountNote(account: NetWorthAccount, t: (key: "tracking" | "closed") => string): string | null {
  const notes = [!account.onBudget && t("tracking"), account.closed && t("closed")].filter(Boolean);
  return notes.length === 0 ? null : notes.join(", ");
}

function Row({
  name,
  note,
  values,
  currency,
  kind,
}: {
  name: string;
  note?: string | null;
  values: number[];
  currency: string;
  kind: "line" | "section" | "net";
}) {
  const rowClass =
    kind === "line" ? "group/row text-neutral-600 hover:bg-neutral-100" : kind === "net" ? "font-semibold" : "font-medium";
  const nameClass =
    kind === "line"
      ? "sticky start-0 bg-neutral-0 py-100 ps-300 pe-200 text-start font-normal whitespace-nowrap group-hover/row:bg-neutral-100"
      : "sticky start-0 bg-neutral-0 px-300 py-100 text-start";
  return (
    <tr className={rowClass}>
      <th scope="row" className={nameClass}>
        {name}
        {note && (
          <>
            {" "}
            <span className="whitespace-nowrap text-small text-neutral-600">({note})</span>
          </>
        )}
      </th>
      {values.map((value, i) => (
        <td key={i} className={cell}>
          <span className={value === 0 ? ZERO_AMOUNT : kind === "net" ? signClass(value) : undefined}>
            {formatMilliunitsLtr(value, currency)}
          </span>
        </td>
      ))}
    </tr>
  );
}

/** Each account's balance at the end of each month, then the totals. */
function MonthTable({ report, currency }: { report: NetWorthReport; currency: string }) {
  const t = useTranslations("reflect");
  const tn = useTranslations("reflect.netWorth");
  return (
    <Card id="net-worth-table" title={t("table.byMonth")} subtitle={tn("tableSubtitle")}>
      <div className="overflow-x-auto border-t border-neutral-200">
        <table className="min-w-full text-small text-neutral-800">
          <MonthTableHead months={report.months} label={tn("account")} summaries={[]} />
          <tbody className="border-t border-neutral-200">
            {report.accounts.map((account) => (
              <Row
                key={account.id}
                name={account.name}
                note={accountNote(account, tn)}
                values={account.balances}
                currency={currency}
                kind="line"
              />
            ))}
          </tbody>
          <tbody className="border-t border-neutral-200">
            <Row name={tn("assets")} values={report.assets} currency={currency} kind="section" />
            <Row name={tn("debts")} values={report.debts} currency={currency} kind="section" />
          </tbody>
          <tbody className="border-t-2 border-neutral-200">
            <Row name={tn("netWorth")} values={report.netWorth} currency={currency} kind="net" />
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * Net Worth (#246): what the accounts add up to at the end of each
 * month. Accounts above zero are assets, below zero debts. Tracking
 * (off-budget) accounts count too.
 */
export function NetWorthReportView({ report, currency }: { report: NetWorthReport; currency: string }) {
  const t = useTranslations("reflect.netWorth");
  return (
    <div className="space-y-300">
      <Summary report={report} currency={currency} />
      {report.accounts.length === 0 || report.months.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-100 px-300 py-400 text-center">
          <p className="text-body text-neutral-600">{t("empty")}</p>
        </div>
      ) : (
        <>
          <Trend report={report} currency={currency} />
          <MonthTable report={report} currency={currency} />
        </>
      )}
    </div>
  );
}
