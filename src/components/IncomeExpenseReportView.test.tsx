/**
 * IncomeExpenseReportView has no client state, so a static render
 * is enough to check its markup.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { IncomeExpenseReportView } from "@/components/IncomeExpenseReportView";
import { buildIncomeExpenseReport } from "@/lib/incomeExpenseReport";
import { buildSpendingReport } from "@/lib/spendingReport";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function report() {
  return buildIncomeExpenseReport({
    expenses: buildSpendingReport({
      months: ["2026-11", "2026-12"],
      categories: [{ id: "rent", name: "Rent", groupId: "home", groupName: "Home" }],
      rows: [{ categoryId: "rent", date: day("2026-11-01"), amount: -1_200_000 }],
    }),
    incomeRows: [{ payeeName: "Employer", date: day("2026-12-01"), amount: 2_000_000 }],
  });
}

const count = (html: string, text: string) => html.split(text).length - 1;

describe("IncomeExpenseReportView", () => {
  it("lists income by payee and expenses by category group in the table", () => {
    const html = renderToStaticMarkup(<IncomeExpenseReportView report={report()} currency="USD" />);
    expect(count(html, ">Employer<")).toBe(1);
    expect(count(html, ">Home<")).toBe(1);
    expect(html).toContain(">Net<");
    expect(html).toContain(">40%<");
  });

  it("names the lines with no payee from the messages", () => {
    const withTransfer = buildIncomeExpenseReport({
      expenses: buildSpendingReport({ months: ["2026-12"], categories: [], rows: [] }),
      incomeRows: [
        { payeeName: null, transferFrom: "Brokerage", date: day("2026-12-01"), amount: 2_000_000 },
        { payeeName: null, date: day("2026-12-02"), amount: 500 },
      ],
    });
    const html = renderToStaticMarkup(<IncomeExpenseReportView report={withTransfer} currency="USD" />);
    expect(html).toContain(">Transfer from Brokerage<");
    expect(html).toContain(">No payee<");
  });

  it("says the category filter narrows expenses only, but just when it's set", () => {
    const note = "The category filter narrows expenses only";
    expect(renderToStaticMarkup(<IncomeExpenseReportView report={report()} currency="USD" />)).not.toContain(note);
    expect(
      renderToStaticMarkup(<IncomeExpenseReportView report={report()} currency="USD" categoriesPicked />),
    ).toContain(note);
  });

  it("says so when the range has neither income nor spending", () => {
    const empty = buildIncomeExpenseReport({
      expenses: buildSpendingReport({ months: ["2026-12"], categories: [], rows: [] }),
      incomeRows: [],
    });
    expect(renderToStaticMarkup(<IncomeExpenseReportView report={empty} currency="USD" />)).toContain(
      "No income or spending in this range.",
    );
  });
});
