import type { Budget } from "@prisma/client";
import {
  toApiAccount,
  toApiPayee,
  toApiScheduledTransaction,
  toApiTransaction,
  type ApiTransactionRow,
  type FlagNames,
} from "@/lib/api/ynabShape";
import {
  MAX_TRANSACTION_LIMIT,
  newestTransactions,
  toMcpAccount,
  toMcpBudget,
  toMcpBudgetMonth,
  toMcpCategoryList,
  toMcpPayee,
  toMcpScheduledTransaction,
  toMcpSpendingReport,
  toMcpTransaction,
} from "@/lib/mcp/shape";

const noFlags: FlagNames = new Map();

function transactionRow(overrides: Partial<ApiTransactionRow> = {}): ApiTransactionRow {
  return {
    id: "t1",
    date: new Date("2026-12-05T00:00:00Z"),
    amount: -42_500,
    memo: "Groceries",
    cleared: "CLEARED",
    approved: true,
    flag: null,
    accountId: "acc-1",
    account: { name: "Checking" },
    payeeId: "payee-1",
    payee: { name: "Shufersal" },
    categoryId: "cat-1",
    category: { name: "Food" },
    importedPayeeName: null,
    transferTransaction: null,
    splitLines: [],
    ...overrides,
  };
}

/** A loaded month as loadPlanMonth returns it, with the internal Inflow
 * group first. */
const loadedMonth = {
  summary: {
    month: "2026-12-01",
    note: null,
    income: 10_000_000,
    budgeted: 8_000_000,
    activity: -3_000_000,
    to_be_budgeted: 2_000_000,
    age_of_money: null,
    deleted: false,
  },
  groups: [
    { id: "g-inflow", name: "Inflow", hidden: false, internal: true },
    { id: "g-1", name: "Bills", hidden: false, internal: false },
  ],
  categories: [
    { id: "c-inflow", category_group_id: "g-inflow", name: "Inflow: Ready to Assign", hidden: false, budgeted: 0, activity: 10_000_000, balance: 2_000_000 },
    { id: "c-1", category_group_id: "g-1", name: "Rent", hidden: false, budgeted: 4_000_000, activity: -4_000_000, balance: 0 },
    { id: "c-2", category_group_id: "g-1", name: "Old phone", hidden: true, budgeted: 0, activity: 0, balance: 15_000 },
  ],
} as never;

describe("toMcpBudget", () => {
  it("gives the budget's own name, currency and whether it's the default", () => {
    const budget = { id: "b1", name: "Home", currency: "ILS" } as Budget;
    expect(toMcpBudget(budget, "b1")).toEqual({ id: "b1", name: "Home", currency: "ILS", is_default: true });
    expect(toMcpBudget(budget, null).is_default).toBe(false);
  });
});

describe("toMcpAccount", () => {
  it("keeps milliunits and adds the formatted amounts", () => {
    const account = toApiAccount(
      { id: "a1", name: "Checking", type: "CHECKING", onBudget: true, closed: false, balance: 1_234_560 },
      1_000_000,
    );
    expect(toMcpAccount(account, "USD")).toEqual({
      id: "a1",
      name: "Checking",
      type: account.type,
      on_budget: true,
      closed: false,
      balance: 1_234_560,
      balance_display: "$1,234.56",
      cleared_balance: 1_000_000,
      cleared_balance_display: "$1,000.00",
      uncleared_balance: 234_560,
      uncleared_balance_display: "$234.56",
    });
  });
});

describe("toMcpPayee", () => {
  it("keeps the id, name and hidden flag", () => {
    expect(toMcpPayee(toApiPayee({ id: "p1", name: "Shufersal", hidden: true }))).toEqual({
      id: "p1",
      name: "Shufersal",
      hidden: true,
    });
  });
});

describe("toMcpBudgetMonth", () => {
  it("uses the budget page's words and leaves out the Inflow category", () => {
    const month = toMcpBudgetMonth(loadedMonth, "USD");
    expect(month).toMatchObject({
      month: "2026-12-01",
      ready_to_assign: 2_000_000,
      ready_to_assign_display: "$2,000.00",
      income: 10_000_000,
      assigned: 8_000_000,
      activity: -3_000_000,
      activity_display: "-$3,000.00",
    });
    expect(month.category_groups).toEqual([
      {
        id: "g-1",
        name: "Bills",
        categories: [
          {
            id: "c-1",
            name: "Rent",
            hidden: false,
            assigned: 4_000_000,
            assigned_display: "$4,000.00",
            activity: -4_000_000,
            activity_display: "-$4,000.00",
            available: 0,
            available_display: "$0.00",
          },
          {
            id: "c-2",
            name: "Old phone",
            hidden: true,
            assigned: 0,
            assigned_display: "$0.00",
            activity: 0,
            activity_display: "$0.00",
            available: 15_000,
            available_display: "$15.00",
          },
        ],
      },
    ]);
  });
});

describe("toMcpCategoryList", () => {
  it("lists groups and categories without figures, Inflow: Ready to Assign first so income can be filed", () => {
    expect(toMcpCategoryList(loadedMonth)).toEqual([
      {
        id: "g-inflow",
        name: "Inflow",
        categories: [{ id: "c-inflow", name: "Inflow: Ready to Assign", hidden: false }],
      },
      {
        id: "g-1",
        name: "Bills",
        categories: [
          { id: "c-1", name: "Rent", hidden: false },
          { id: "c-2", name: "Old phone", hidden: true },
        ],
      },
    ]);
  });
});

describe("toMcpTransaction", () => {
  it("gives a plain transaction with its amount formatted", () => {
    const result = toMcpTransaction(toApiTransaction(transactionRow(), noFlags), "ILS");
    expect(result).toMatchObject({
      id: "t1",
      date: "2026-12-05",
      amount: -42_500,
      account_name: "Checking",
      payee_name: "Shufersal",
      category_name: "Food",
      memo: "Groceries",
      approved: true,
      flag: null,
      split_lines: [],
    });
    expect(result.amount_display).toContain("42.50");
  });

  it("names the flag and lists a split's lines", () => {
    const row = transactionRow({
      flag: "RED",
      categoryId: null,
      category: null,
      splitLines: [
        { id: "l1", amount: -30_000, memo: null, categoryId: "cat-1", category: { name: "Food" }, transferTransaction: null },
        { id: "l2", amount: -12_500, memo: "Soap", categoryId: "cat-3", category: { name: "Home" }, transferTransaction: null },
      ],
    });
    const result = toMcpTransaction(toApiTransaction(row, new Map([["RED", "Check"]]) as FlagNames), "USD");
    expect(result.flag).toEqual({ color: "red", name: "Check" });
    expect(result.category_id).toBeNull();
    expect(result.split_lines).toEqual([
      { id: "l1", amount: -30_000, amount_display: "-$30.00", category_id: "cat-1", category_name: "Food", memo: null, transfer_account_id: null },
      { id: "l2", amount: -12_500, amount_display: "-$12.50", category_id: "cat-3", category_name: "Home", memo: "Soap", transfer_account_id: null },
    ]);
  });
});

describe("toMcpScheduledTransaction", () => {
  it("leads with the next date", () => {
    const schedule = toApiScheduledTransaction({
      id: "s1",
      anchorDate: new Date("2026-01-10T00:00:00Z"),
      nextDate: new Date("2027-01-10T00:00:00Z"),
      frequency: "MONTHLY",
      amount: -1_000_000,
      memo: null,
      accountId: "acc-1",
      account: { name: "Checking" },
      payeeId: "payee-2",
      payee: { name: "Landlord" },
      categoryId: "cat-2",
      category: { name: "Rent" },
      transferAccountId: null,
      transferAccount: null,
    });
    expect(toMcpScheduledTransaction(schedule, "USD")).toEqual({
      id: "s1",
      next_date: "2027-01-10",
      first_date: "2026-01-10",
      frequency: schedule.frequency,
      amount: -1_000_000,
      amount_display: "-$1,000.00",
      account_id: "acc-1",
      account_name: "Checking",
      payee_name: "Landlord",
      category_name: "Rent",
      memo: null,
    });
  });
});

describe("toMcpSpendingReport", () => {
  it("gives totals per group and category", () => {
    const report = toMcpSpendingReport(
      {
        months: ["2026-11", "2026-12"],
        monthTotals: [100_000, 300_000],
        total: 400_000,
        averagePerMonth: 200_000,
        groups: [
          {
            id: "g-1",
            name: "Food",
            monthTotals: [100_000, 300_000],
            total: 400_000,
            categories: [{ id: "c-1", name: "Groceries", monthTotals: [100_000, 300_000], total: 400_000 }],
          },
        ],
      },
      "USD",
    );
    expect(report).toEqual({
      months: ["2026-11", "2026-12"],
      total: 400_000,
      total_display: "$400.00",
      average_per_month: 200_000,
      average_per_month_display: "$200.00",
      category_groups: [
        {
          id: "g-1",
          name: "Food",
          total: 400_000,
          total_display: "$400.00",
          categories: [{ id: "c-1", name: "Groceries", total: 400_000, total_display: "$400.00" }],
        },
      ],
    });
  });
});

describe("newestTransactions", () => {
  const list = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"].map((date, i) => ({ id: `t${i}`, date }));

  it("lists newest first", () => {
    expect(newestTransactions(list).transactions.map((t) => t.date)).toEqual([
      "2026-12-04",
      "2026-12-03",
      "2026-12-02",
      "2026-12-01",
    ]);
  });

  it("stops at the until date, inclusive", () => {
    const result = newestTransactions(list, { untilDate: "2026-12-02" });
    expect(result.transactions.map((t) => t.date)).toEqual(["2026-12-02", "2026-12-01"]);
    expect(result.total_matching).toBe(2);
  });

  it("keeps the newest when the limit cuts the list, and says so", () => {
    const result = newestTransactions(list, { limit: 2 });
    expect(result.transactions.map((t) => t.date)).toEqual(["2026-12-04", "2026-12-03"]);
    expect(result).toMatchObject({ total_matching: 4, truncated: true });
  });

  it("keeps the limit between 1 and the maximum", () => {
    expect(newestTransactions(list, { limit: 0 }).transactions).toHaveLength(1);
    const many = Array.from({ length: MAX_TRANSACTION_LIMIT + 5 }, (_, i) => ({ date: `2026-01-01`, id: `${i}` }));
    expect(newestTransactions(many, { limit: 10_000 }).transactions).toHaveLength(MAX_TRANSACTION_LIMIT);
  });
});
