/**
 * NetWorthReportView has no hooks or client state, so a static render is
 * enough to check its markup.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { NetWorthReportView } from "@/components/NetWorthReportView";
import { buildNetWorthReport } from "@/lib/netWorthReport";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function report() {
  return buildNetWorthReport({
    months: ["2026-11", "2026-12"],
    accounts: [
      { id: "checking", name: "Checking", onBudget: true, closed: false },
      { id: "card", name: "Credit Card", onBudget: false, closed: false },
      { id: "old", name: "Old Savings", onBudget: true, closed: true },
    ],
    openingByAccount: new Map([
      ["checking", 1_000_000],
      ["card", -250_000],
      ["old", 50_000],
    ]),
    rows: [
      { accountId: "checking", date: day("2026-12-01"), amount: 500_000 },
      { accountId: "old", date: day("2026-11-02"), amount: -50_000 },
    ],
  });
}

const count = (html: string, text: string) => html.split(text).length - 1;

describe("NetWorthReportView", () => {
  it("lists each account's balances, then assets, debts and net worth", () => {
    const html = renderToStaticMarkup(<NetWorthReportView report={report()} currency="USD" />);
    expect(count(html, "Checking<")).toBe(1);
    expect(html).toContain("Credit Card <span");
    for (const row of [">Assets<", ">Debts<", ">Net worth<"]) expect(html).toContain(row);
    expect(html).toContain("$1,250.00");
  });

  it("marks tracking and closed accounts", () => {
    const html = renderToStaticMarkup(<NetWorthReportView report={report()} currency="USD" />);
    expect(html).toContain("(Tracking)");
    expect(html).toContain("(Closed)");
  });

  it("shows the change since the start with its sign", () => {
    const html = renderToStaticMarkup(<NetWorthReportView report={report()} currency="USD" />);
    expect(html).toContain("\u2066+$450.00\u2069");
  });

  it("has no Average or Total column, since balances don't add up across months", () => {
    const html = renderToStaticMarkup(<NetWorthReportView report={report()} currency="USD" />);
    expect(html).not.toContain(">Average<");
    expect(html).not.toContain(">Total<");
  });

  it("says so when no account has a balance", () => {
    const empty = buildNetWorthReport({ months: ["2026-12"], accounts: [], openingByAccount: new Map(), rows: [] });
    expect(renderToStaticMarkup(<NetWorthReportView report={empty} currency="USD" />)).toContain(
      "No account has a balance in this range.",
    );
  });
});
