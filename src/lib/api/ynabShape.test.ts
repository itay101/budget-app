import {
  currencyFormat,
  isoDate,
  isoMonth,
  toApiAccount,
  toApiCategory,
  toApiMonthSummary,
  toApiPayee,
  toApiScheduledTransaction,
  toApiTransaction,
  toScheduledTransactionSummary,
  toTransactionSummary,
  type ApiScheduledRow,
  type ApiTransactionRow,
} from "@/lib/api/ynabShape";

const noFlags = new Map();

function transaction(overrides: Partial<ApiTransactionRow> = {}): ApiTransactionRow {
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

function scheduled(overrides: Partial<ApiScheduledRow> = {}): ApiScheduledRow {
  return {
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
    ...overrides,
  };
}

describe("dates", () => {
  it("writes dates as YYYY-MM-DD and months as their 1st", () => {
    expect(isoDate(new Date("2026-12-05T00:00:00Z"))).toBe("2026-12-05");
    expect(isoMonth(new Date("2026-12-01T00:00:00Z"))).toBe("2026-12-01");
  });
});

describe("currencyFormat", () => {
  it("describes a currency the way YNAB does", () => {
    expect(currencyFormat("USD")).toMatchObject({
      iso_code: "USD",
      decimal_digits: 2,
      decimal_separator: ".",
      group_separator: ",",
      symbol_first: true,
      example_format: "123,456.79",
    });
  });

  it("follows a currency's own decimal digits", () => {
    expect(currencyFormat("JPY")).toMatchObject({ decimal_digits: 0, example_format: "123,457" });
  });
});

describe("toApiAccount", () => {
  it("maps the type and splits the balance into cleared and uncleared", () => {
    expect(
      toApiAccount(
        { id: "a1", name: "House", type: "OTHER", onBudget: false, closed: false, balance: 10_000 },
        7_500,
      ),
    ).toMatchObject({
      type: "otherAsset",
      on_budget: false,
      balance: 10_000,
      cleared_balance: 7_500,
      uncleared_balance: 2_500,
      transfer_payee_id: null,
      deleted: false,
    });
  });
});

describe("toApiPayee", () => {
  it("keeps hidden and has no transfer account", () => {
    expect(toApiPayee({ id: "p1", name: "Shufersal", hidden: true })).toEqual({
      id: "p1",
      name: "Shufersal",
      transfer_account_id: null,
      deleted: false,
      hidden: true,
    });
  });
});

describe("toApiCategory", () => {
  it("names the group and reports Available as balance", () => {
    expect(
      toApiCategory(
        { id: "c1", name: "Food", hidden: false, budgeted: 500_000, activity: -42_500, available: 457_500 },
        { id: "g1", name: "Everyday" },
      ),
    ).toMatchObject({
      category_group_id: "g1",
      category_group_name: "Everyday",
      internal: false,
      budgeted: 500_000,
      activity: -42_500,
      balance: 457_500,
    });
  });
});

describe("toApiMonthSummary", () => {
  it("reports Ready to Assign as to_be_budgeted", () => {
    expect(
      toApiMonthSummary({
        month: new Date("2026-12-01T00:00:00Z"),
        income: 1_000_000,
        budgeted: 800_000,
        activity: -300_000,
        readyToAssign: 200_000,
      }),
    ).toMatchObject({ month: "2026-12-01", income: 1_000_000, to_be_budgeted: 200_000, age_of_money: null });
  });
});

describe("toApiTransaction", () => {
  it("maps an ordinary transaction", () => {
    expect(
      toApiTransaction(transaction({ flag: "RED" }), new Map([["RED", "Refund"]])),
    ).toMatchObject({
      date: "2026-12-05",
      amount: -42_500,
      cleared: "cleared",
      flag_color: "red",
      flag_name: "Refund",
      payee_id: "payee-1",
      payee_name: "Shufersal",
      category_id: "cat-1",
      category_name: "Food",
      transfer_account_id: null,
      subtransactions: [],
    });
  });

  it("names a transfer's payee after the other account", () => {
    const result = toApiTransaction(
      transaction({
        payeeId: null,
        payee: null,
        categoryId: null,
        category: null,
        transferTransaction: { id: "t2", accountId: "acc-2", account: { name: "Savings" } },
      }),
      noFlags,
    );
    expect(result).toMatchObject({
      payee_id: null,
      payee_name: "Transfer: Savings",
      transfer_account_id: "acc-2",
      transfer_transaction_id: "t2",
    });
  });

  it("puts a split's lines in subtransactions and leaves its category empty", () => {
    const result = toApiTransaction(
      transaction({
        splitLines: [
          { id: "l1", amount: -30_000, memo: null, categoryId: "cat-1", category: { name: "Food" }, transferTransaction: null },
          {
            id: "l2",
            amount: -12_500,
            memo: "to savings",
            categoryId: null,
            category: null,
            transferTransaction: { id: "t3", accountId: "acc-2", account: { name: "Savings" } },
          },
        ],
      }),
      noFlags,
    );
    expect(result.category_id).toBeNull();
    expect(result.category_name).toBeNull();
    expect(result.subtransactions).toEqual([
      expect.objectContaining({ id: "l1", transaction_id: "t1", category_name: "Food", payee_name: null }),
      expect.objectContaining({ id: "l2", payee_name: "Transfer: Savings", transfer_account_id: "acc-2" }),
    ]);
  });

  it("drops the names and lines in the plan export's summary", () => {
    const summary = toTransactionSummary(toApiTransaction(transaction(), noFlags));
    expect(summary).not.toHaveProperty("account_name");
    expect(summary).not.toHaveProperty("payee_name");
    expect(summary).not.toHaveProperty("category_name");
    expect(summary).not.toHaveProperty("subtransactions");
    expect(summary).toHaveProperty("payee_id", "payee-1");
  });
});

describe("toApiScheduledTransaction", () => {
  it("maps frequency and dates", () => {
    expect(toApiScheduledTransaction(scheduled())).toMatchObject({
      date_first: "2026-01-10",
      date_next: "2027-01-10",
      frequency: "monthly",
      payee_name: "Landlord",
      subtransactions: [],
    });
    expect(toApiScheduledTransaction(scheduled({ frequency: "ONCE" })).frequency).toBe("never");
  });

  it("names a scheduled transfer's payee after the other account", () => {
    expect(
      toApiScheduledTransaction(
        scheduled({ transferAccountId: "acc-2", transferAccount: { name: "Savings" } }),
      ),
    ).toMatchObject({ payee_id: null, payee_name: "Transfer: Savings", transfer_account_id: "acc-2" });
  });

  it("drops the names in the summary", () => {
    expect(toScheduledTransactionSummary(toApiScheduledTransaction(scheduled()))).not.toHaveProperty(
      "account_name",
    );
  });
});
