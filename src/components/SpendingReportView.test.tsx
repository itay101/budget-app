/**
 * SpendingReportView has no hooks or client state, so a static render is
 * enough to check its markup (no jsdom needed).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { SpendingReportView } from "@/components/SpendingReportView";
import { buildSpendingReport } from "@/lib/spendingReport";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function render() {
  const report = buildSpendingReport({
    months: ["2026-11", "2026-12"],
    categories: [{ id: "rent", name: "Rent", groupId: "home", groupName: "Home" }],
    rows: [
      { categoryId: "rent", date: day("2026-11-01"), amount: -1_200_000 },
      { categoryId: null, date: day("2026-12-03"), amount: -45_000 },
    ],
  });
  return renderToStaticMarkup(<SpendingReportView report={report} currency="USD" />);
}

const count = (html: string, text: string) => html.split(text).length - 1;

describe("SpendingReportView", () => {
  it("shows Uncategorized once in the breakdown and once in the table", () => {
    const html = render();
    expect(count(html, ">Uncategorized<")).toBe(2);
  });

  it("still lists a group's categories under it", () => {
    const html = render();
    expect(count(html, ">Home<")).toBe(2);
    expect(count(html, ">Rent<")).toBe(2);
  });
});
