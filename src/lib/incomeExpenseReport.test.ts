import { buildIncomeExpenseReport, INCOME_NO_PAYEE_ID } from "@/lib/incomeExpenseReport";
import { buildSpendingReport } from "@/lib/spendingReport";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const months = ["2026-10", "2026-11", "2026-12"];

function expenses(rows: { amount: number; date: string }[] = []) {
  return buildSpendingReport({
    months,
    categories: [{ id: "rent", name: "Rent", groupId: "home", groupName: "Home" }],
    rows: rows.map((r) => ({ categoryId: "rent", date: day(r.date), amount: r.amount })),
  });
}

describe("buildIncomeExpenseReport (#246)", () => {
  it("groups income by payee, largest first, with a figure per month", () => {
    const report = buildIncomeExpenseReport({
      expenses: expenses(),
      incomeRows: [
        { payeeName: "Employer", date: day("2026-10-10"), amount: 10_000_000 },
        { payeeName: "Employer", date: day("2026-11-10"), amount: 10_000_000 },
        { payeeName: "Side gig", date: day("2026-12-03"), amount: 500_000 },
      ],
    });
    expect(report.income.lines.map((l) => [l.name, l.monthTotals, l.total])).toEqual([
      ["Employer", [10_000_000, 10_000_000, 0], 20_000_000],
      ["Side gig", [0, 0, 500_000], 500_000],
    ]);
    expect(report.income.monthTotals).toEqual([10_000_000, 10_000_000, 500_000]);
    expect(report.income.total).toBe(20_500_000);
  });

  it("puts income with no payee on one line and skips rows outside the range", () => {
    const report = buildIncomeExpenseReport({
      expenses: expenses(),
      incomeRows: [
        { payeeName: null, date: day("2026-11-01"), amount: 1_000 },
        { payeeName: null, date: day("2026-12-31"), amount: 2_000 },
        { payeeName: "Employer", date: day("2027-01-01"), amount: 9_000_000 },
      ],
    });
    expect(report.income.lines).toEqual([
      { id: INCOME_NO_PAYEE_ID, name: "No payee", monthTotals: [0, 1_000, 2_000], total: 3_000 },
    ]);
  });

  it("puts money in from a Tracking account on a line named for that account", () => {
    const report = buildIncomeExpenseReport({
      expenses: expenses(),
      incomeRows: [
        { payeeName: null, transferFrom: "Brokerage", date: day("2026-11-01"), amount: 4_000 },
        { payeeName: null, transferFrom: null, date: day("2026-11-02"), amount: 1_000 },
      ],
    });
    expect(report.income.lines).toEqual([
      {
        id: "transfer:Brokerage",
        name: "Transfer from Brokerage",
        transferFrom: "Brokerage",
        monthTotals: [0, 4_000, 0],
        total: 4_000,
      },
      { id: INCOME_NO_PAYEE_ID, name: "No payee", monthTotals: [0, 1_000, 0], total: 1_000 },
    ]);
  });

  it("drops a payee whose income nets to zero in every month", () => {
    const report = buildIncomeExpenseReport({
      expenses: expenses(),
      incomeRows: [
        { payeeName: "Refunded", date: day("2026-11-01"), amount: 5_000 },
        { payeeName: "Refunded", date: day("2026-11-20"), amount: -5_000 },
      ],
    });
    expect(report.income.lines).toEqual([]);
  });

  it("works out net, averages and savings rate from income and expenses", () => {
    const report = buildIncomeExpenseReport({
      expenses: expenses([
        { amount: -4_000_000, date: "2026-10-05" },
        { amount: -12_000_000, date: "2026-11-05" },
      ]),
      incomeRows: [
        { payeeName: "Employer", date: day("2026-10-10"), amount: 10_000_000 },
        { payeeName: "Employer", date: day("2026-11-10"), amount: 10_000_000 },
      ],
    });
    expect(report.netMonthTotals).toEqual([6_000_000, -2_000_000, 0]);
    expect(report.net).toBe(4_000_000);
    expect(report.averageIncome).toBe(6_666_667);
    expect(report.averageExpenses).toBe(5_333_333);
    expect(report.averageNet).toBe(1_333_333);
    expect(report.savingsRate).toBe(20);
  });

  it("has no savings rate without income, and a negative one when spending tops income", () => {
    expect(buildIncomeExpenseReport({ expenses: expenses([{ amount: -1_000, date: "2026-12-01" }]), incomeRows: [] }).savingsRate).toBeNull();
    const overspent = buildIncomeExpenseReport({
      expenses: expenses([{ amount: -15_000_000, date: "2026-12-01" }]),
      incomeRows: [{ payeeName: "Employer", date: day("2026-12-10"), amount: 10_000_000 }],
    });
    expect(overspent.savingsRate).toBe(-50);
  });
});
