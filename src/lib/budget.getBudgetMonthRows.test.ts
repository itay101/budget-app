import { getBudgetMonthRows } from "./budget";
import { prisma } from "@/lib/prisma";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { UNCATEGORIZED } from "@/lib/transactionFilters";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    budget: { findUniqueOrThrow: jest.fn() },
    categoryGroup: {
      findMany: jest.fn(),
    },
    categoryMonth: {
      findMany: jest.fn(),
      aggregate: jest.fn(),
    },
    transaction: {
      count: jest.fn(),
    },
    $queryRaw: jest.fn(),
  },
}));

const mockFindMany = jest.mocked(prisma.categoryGroup.findMany);
const mockAssignments = jest.mocked(prisma.categoryMonth.findMany);
const mockAssignedLater = jest.mocked(prisma.categoryMonth.aggregate);
const mockUncategorizedCount = jest.mocked(prisma.transaction.count);
// Two raw queries run: the categories' per-month activity, and Ready to
// Assign's on-budget income and Uncategorized totals (its SQL selects a
// "kind" column). $queryRaw hands each call to its own stub.
const mockActivityByMonth = jest.fn();
const mockReadyToAssignRows = jest.fn();

// Budget Months are UTC firsts-of-month (#124); Jest's TZ=Asia/Jerusalem
// would expose any local-time month math.
const month = new Date(Date.UTC(2026, 2, 1)); // Mar 1, 2026 UTC
const nextMonth = new Date(Date.UTC(2026, 3, 1)); // Apr 1, 2026 UTC
// The current Budget Month, passed explicitly so the tests don't depend on
// today's date.
const current = month;

const mockCardTransfers = jest.fn();
// Transfers from a card into a cash account, by month (ADR 0044).
const mockDebtInflows = jest.fn();
// Each card's rows in order, for the in-credit rule (ADR 0045).
const mockCardRows = jest.fn();
// Each card's balance at the end of the month (ADR 0042), read only from
// the current month on and only when the budget has a Payment Category.
const mockCardBalances = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.budget.findUniqueOrThrow).mockResolvedValue({ currency: "USD", expectedIncomes: [] } as never);
  mockAssignments.mockResolvedValue([]);
  mockAssignedLater.mockResolvedValue({ _sum: { budgeted: null } } as never);
  mockActivityByMonth.mockResolvedValue([]);
  mockReadyToAssignRows.mockResolvedValue([]);
  mockCardTransfers.mockResolvedValue([]);
  mockDebtInflows.mockResolvedValue([]);
  mockCardRows.mockResolvedValue([]);
  mockCardBalances.mockResolvedValue([]);
  mockUncategorizedCount.mockResolvedValue(0);
  jest.mocked(prisma.$queryRaw).mockImplementation(((sql: TemplateStringsArray, ...values: unknown[]) => {
    const text = sql.join("");
    if (text.includes('"kind"')) return mockReadyToAssignRows(sql, ...values);
    if (text.includes("otherAccount")) return mockCardTransfers(sql, ...values);
    if (text.includes('"debtInflow"')) return mockDebtInflows(sql, ...values);
    if (text.includes('"parentId"')) return mockCardRows(sql, ...values);
    if (text.includes('"balance"')) return mockCardBalances(sql, ...values);
    return mockActivityByMonth(sql, ...values);
  }) as never);
});

describe("getBudgetMonthRows", () => {
  it("scopes the category-group query to the given budget and the month boundary to lt nextMonth", async () => {
    mockFindMany.mockResolvedValue([]);

    await getBudgetMonthRows("budget-1", month, current);

    expect(mockFindMany).toHaveBeenCalledWith({
      // The system Inflow group is never a section of the page (ADR 0008).
      where: {
        budgetId: "budget-1",
        OR: [{ systemKind: null }, { systemKind: "CREDIT_CARD_PAYMENTS" }],
      },
      orderBy: { sortOrder: "asc" },
      include: {
        categories: {
          orderBy: { sortOrder: "asc" },
          include: {
            months: { where: { month } },
            transactions: {
              where: { date: { gte: month, lt: nextMonth }, account: { onBudget: true } },
              select: { amount: true },
            },
            targets: { orderBy: { startMonth: "desc" } },
            targetSnoozes: { where: { month }, select: { id: true } },
          },
        },
      },
    });
    // No categories: nothing to roll over, so no per-month queries run.
    expect(mockAssignments).not.toHaveBeenCalled();
    expect(mockActivityByMonth).not.toHaveBeenCalled();
  });

  it("loads every earlier month's non-zero assignments and per-month activity for the budget's categories", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [{ id: "cat-1", name: "Groceries", hidden: false, months: [], transactions: [], targets: [], targetSnoozes: [] }],
      },
    ] as never);

    await getBudgetMonthRows("budget-1", month, current);

    expect(mockAssignments).toHaveBeenCalledWith({
      where: { categoryId: { in: ["cat-1"] }, month: { lt: nextMonth }, budgeted: { not: 0 } },
      select: { categoryId: true, month: true, budgeted: true },
    });
    const [sql, ...values] = mockActivityByMonth.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(sql.join("?")).toContain("date_trunc('month', t.\"date\")");
    // Off-budget accounts never count (ADR 0008).
    expect(sql.join("?")).toContain('a."onBudget" = true');
    expect(sql.join("?")).toContain('a."type"');
    expect(sql.join("?")).toContain("GROUP BY 1, 2, 3, 4");
    // A plain timestamp literal, so the session time zone can't move the bound.
    expect(values).toContainEqual("2026-04-01");
    expect(sql.join("?")).toContain("?::timestamp");
  });

  it("builds a row per visible category, using this month's budgeted/activity and the rolled-forward available", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [
          {
            id: "cat-1",
            name: "Groceries",
            hidden: false,
            months: [{ budgeted: 5000 }],
            transactions: [{ amount: -1200 }, { amount: -800 }], targets: [], targetSnoozes: [],
          },
        ],
      },
    ] as never);
    // Jan +$100 assigned, $20 spent -> $80 carried into Mar (Feb empty).
    mockAssignments.mockResolvedValue([
      { categoryId: "cat-1", month: new Date(Date.UTC(2026, 0, 1)), budgeted: 10000 },
      { categoryId: "cat-1", month, budgeted: 5000 },
    ] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "cat-1", month: "2026-01", amount: BigInt(-2000) },
      { categoryId: "cat-1", month: "2026-03", amount: BigInt(-2000) },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups).toEqual([
      {
        id: "group-1",
        name: "Everyday Expenses",
        isEmpty: false,
        locked: false,
        categories: [
          {
            id: "cat-1",
            name: "Groceries",
            budgeted: 5000,
            activity: -2000,
            carriedIn: 8000,
            available: 11000, // 8000 carried in + 5000 - 2000
            hidden: false,
            payment: false,
            loanPayment: false,
            target: null,
            history: [],
            need: null,
            snoozed: false,
            status: "none",
            overspending: 0,
            creditOverspending: 0,
          },
        ],
      },
    ]);
  });

  it("marks a group with zero categories at all as isEmpty", async () => {
    mockFindMany.mockResolvedValue([
      { id: "group-1", name: "Empty Group", categories: [] },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups).toEqual([
      { id: "group-1", name: "Empty Group", isEmpty: true, locked: false, categories: [] },
    ]);
  });

  it("does not mark a group holding only hidden categories as isEmpty, even though it renders no visible rows", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Mixed",
        categories: [
          {
            id: "cat-hidden",
            name: "Old Category",
            hidden: true,
            months: [],
            transactions: [], targets: [], targetSnoozes: [],
          },
        ],
      },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups).toEqual([
      { id: "group-1", name: "Mixed", isEmpty: false, locked: false, categories: [] },
    ]);
  });

  it("filters hidden categories out of a group's rendered rows and collects them under their group name instead", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [
          {
            id: "cat-visible",
            name: "Groceries",
            hidden: false,
            months: [{ budgeted: 5000 }],
            transactions: [], targets: [], targetSnoozes: [],
          },
          {
            id: "cat-hidden",
            name: "Old Category",
            hidden: true,
            months: [{ budgeted: 0 }],
            transactions: [{ amount: -300 }], targets: [], targetSnoozes: [],
          },
        ],
      },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories).toEqual([
      expect.objectContaining({ id: "cat-visible" }),
    ]);
    expect(result.hiddenCategories).toEqual([
      expect.objectContaining({ id: "cat-hidden", groupName: "Everyday Expenses" }),
    ]);
  });

  it("includes hidden categories in categoryOptions since they still need a place to move money to/from", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [
          {
            id: "cat-hidden",
            name: "Old Category",
            hidden: true,
            months: [],
            transactions: [], targets: [], targetSnoozes: [],
          },
        ],
      },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.categoryOptions).toEqual([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [{ id: "cat-hidden", name: "Old Category", available: 0 }],
      },
    ]);
  });

  // ADR 0009: an overspent category starts the next month at 0.
  it("resets last month's overspending to 0 instead of carrying it into this month", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [
          { id: "cat-1", name: "Dining", hidden: false, months: [{ budgeted: 1000 }], transactions: [], targets: [], targetSnoozes: [] },
        ],
      },
    ] as never);
    mockAssignments.mockResolvedValue([
      { categoryId: "cat-1", month: new Date(Date.UTC(2026, 1, 1)), budgeted: 2000 },
      { categoryId: "cat-1", month, budgeted: 1000 },
    ] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "cat-1", month: "2026-02", amount: BigInt(-5000) },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({ carriedIn: 0, available: 1000 });
    expect(result.categoryOptions[0].categories[0].available).toBe(1000);
  });

  it("resets a hidden category's overspending the same way", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        categories: [{ id: "cat-hidden", name: "Old Gym", hidden: true, months: [], transactions: [], targets: [], targetSnoozes: [] }],
      },
    ] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "cat-hidden", month: "2026-02", amount: BigInt(-3000) },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.hiddenCategories[0]).toMatchObject({ carriedIn: 0, available: 0 });
  });

  // ADR 0011: the latest target row on or before the month applies; plan
  // totals cover hidden categories too.
  it("attaches each category's target, need and status, and sums the plan totals", async () => {
    const setAside = (amount: number) => ({
      startMonth: new Date(Date.UTC(2026, 0, 1)),
      kind: "SET_ASIDE",
      cadence: "MONTHLY",
      amount,
      weekday: null,
      dueDay: null,
      dueDate: null,
    });
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        categories: [
          { id: "rent", name: "Rent", hidden: false, months: [{ budgeted: 1000 }], transactions: [], targets: [setAside(4000)], targetSnoozes: [] },
          { id: "gym", name: "Gym", hidden: true, months: [], transactions: [], targets: [setAside(500)], targetSnoozes: [] },
          { id: "gifts", name: "Gifts", hidden: false, months: [], transactions: [], targets: [setAside(200)], targetSnoozes: [{ id: "s1" }] },
        ],
      },
    ] as never);
    mockAssignments.mockResolvedValue([{ categoryId: "rent", month, budgeted: 1000 }] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories).toEqual([
      expect.objectContaining({ id: "rent", status: "underfunded", snoozed: false, need: { ask: 4000, needed: 3000 } }),
      expect.objectContaining({ id: "gifts", status: "snoozed", snoozed: true, need: { ask: 200, needed: 0 } }),
    ]);
    expect(result.hiddenCategories[0]).toMatchObject({ id: "gym", status: "underfunded" });
    expect(result.totals).toEqual({
      needed: 3000 + 500,
      overspending: 0,
      underfunded: 3000 + 500,
      costToBeMe: 4000 + 500 + 200,
    });
  });

  it("keeps an earlier month on the row it started from after a later month edits the target", async () => {
    // Set aside $100 from Jan, edited to $250 from Mar. Every row loads;
    // the one in effect is picked per month.
    const targets = [
      { startMonth: new Date(Date.UTC(2026, 2, 1)), amount: 250000 },
      { startMonth: new Date(Date.UTC(2026, 0, 1)), amount: 100000 },
    ].map((row) => ({ ...row, kind: "SET_ASIDE", cadence: "MONTHLY", weekday: null, dueDay: null, dueDate: null }));
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        categories: [{ id: "rent", name: "Rent", hidden: false, months: [], transactions: [], targets, targetSnoozes: [] }],
      },
    ] as never);

    const ask = async (m: Date) => (await getBudgetMonthRows("budget-1", m)).groups[0].categories[0].need?.ask;

    expect(await ask(new Date(Date.UTC(2026, 1, 1)))).toBe(100000);
    expect(await ask(new Date(Date.UTC(2026, 2, 1)))).toBe(250000);
    expect(await ask(new Date(Date.UTC(2026, 3, 1)))).toBe(250000);
  });

  it("reports each row's overspending as a positive figure", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        categories: [
          { id: "power", name: "Power", hidden: false, months: [], transactions: [], targets: [], targetSnoozes: [] },
          { id: "food", name: "Food", hidden: true, months: [], transactions: [], targets: [], targetSnoozes: [] },
        ],
      },
    ] as never);
    mockAssignments.mockResolvedValue([{ categoryId: "food", month, budgeted: 5000 }] as never);
    mockActivityByMonth.mockResolvedValue([{ categoryId: "power", month: "2026-03", amount: BigInt(-4000) }] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({ available: -4000, overspending: 4000, status: "overspent" });
    expect(result.hiddenCategories[0]).toMatchObject({ available: 5000, overspending: 0 });
    expect(result.totals.overspending).toBe(4000);
  });

  it("treats a NONE row as no target", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        categories: [
          {
            id: "rent",
            name: "Rent",
            hidden: false,
            months: [],
            transactions: [],
            targets: [{ startMonth: month, kind: "NONE", cadence: null, amount: 0, weekday: null, dueDay: null, dueDate: null }],
            targetSnoozes: [],
          },
        ],
      },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({ target: null, need: null, status: "none" });
  });

  it("gives a yearly Set aside this cycle's assignments, not its balance", async () => {
    // Due Jun 1 each year, so the cycle runs Jul 2025 - Jun 2026. $600
    // assigned in Jan and spent; nothing carried into March.
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        categories: [
          {
            id: "insurance",
            name: "Insurance",
            hidden: false,
            months: [],
            transactions: [],
            targets: [
              {
                startMonth: new Date(Date.UTC(2025, 0, 1)),
                kind: "SET_ASIDE",
                cadence: "YEARLY",
                amount: 1200000,
                weekday: null,
                dueDay: null,
                dueDate: new Date(Date.UTC(2026, 5, 1)),
              },
            ],
            targetSnoozes: [],
          },
        ],
      },
    ] as never);
    mockAssignments.mockResolvedValue([
      { categoryId: "insurance", month: new Date(Date.UTC(2026, 0, 1)), budgeted: 600000 },
    ] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "insurance", month: "2026-01", amount: BigInt(-600000) },
    ] as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    // ($1,200 - $600 set aside this cycle) / Mar..Jun (4 months) = $150.
    expect(result.groups[0].categories[0]).toMatchObject({
      carriedIn: 0,
      need: { ask: 150000, needed: 150000, goal: { have: 600000, amount: 1200000 } },
    });
  });
});

describe("getBudgetMonthRows credit cards (ADR 0010)", () => {
  const groups = [
    {
      id: "group-1",
      name: "Everyday Expenses",
      systemKind: null,
      categories: [
        {
          id: "groceries",
          name: "Groceries",
          hidden: false,
          paymentForAccountId: null,
          months: [{ budgeted: 40_000 }],
          transactions: [{ amount: -100_000 }],
          targets: [],
          targetSnoozes: [],
        },
      ],
    },
    {
      id: "cc",
      name: "Credit Card Payments",
      systemKind: "CREDIT_CARD_PAYMENTS",
      categories: [
        {
          id: "pay-visa",
          name: "Visa",
          hidden: false,
          paymentForAccountId: "visa",
          months: [],
          transactions: [],
          targets: [],
          targetSnoozes: [],
        },
      ],
    },
  ];

  it("funds the Payment Category for covered card spending and keeps credit overspending out of Ready to Assign", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockAssignments.mockResolvedValue([{ categoryId: "groceries", month, budgeted: 40_000 }] as never);
    mockActivityByMonth.mockResolvedValue([
      {
        categoryId: "groceries",
        accountId: "visa",
        accountType: "CREDIT_CARD",
        month: "2026-03",
        amount: BigInt(-100_000),
      },
    ]);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-03", amount: BigInt(200_000), accountType: "" }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups.map((group) => group.id)).toEqual(["group-1", "cc"]);
    expect(result.groups[1].locked).toBe(true);
    expect(result.groups[0].categories[0]).toMatchObject({
      available: -60_000,
      overspending: 0,
      creditOverspending: 60_000,
      status: "credit_overspent",
      payment: false,
    });
    expect(result.groups[1].categories[0]).toMatchObject({
      name: "Visa",
      payment: true,
      activity: 40_000,
      available: 40_000,
      overspending: 0,
      creditOverspending: 0,
    });
    // Income 200 − assigned 40. The uncovered 60 is credit overspending, not cash.
    expect(result.readyToAssign).toMatchObject({ overspent: 0, total: 160_000 });
    expect(result.totals.overspending).toBe(0);
  });

  it("shows uncategorized card spending as credit overspending on the Uncategorized row", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockUncategorizedCount.mockResolvedValue(1);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "uncategorized", month: "2026-03", amount: BigInt(-25_000), accountId: "visa", accountType: "CREDIT_CARD" },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toEqual({
      activity: -25_000,
      available: -25_000,
      count: 1,
      cashOverspending: 0,
      creditOverspending: 25_000,
    });
    // Nothing covers it, so it stays card debt and never reaches Ready to Assign.
    expect(result.readyToAssign.overspent).toBe(0);
    expect(result.totals.overspending).toBe(0);
  });

  it("shows a positive uncategorized card Starting Balance on the Uncategorized row, not as income", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockReadyToAssignRows.mockResolvedValue([
      // The query reports a card Starting Balance without its card, so it folds as cash.
      { kind: "uncategorized", month: "2026-03", amount: BigInt(50_000), accountId: "", accountType: "" },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toMatchObject({ available: 50_000, cashOverspending: 0, creditOverspending: 0 });
    expect(result.readyToAssign).toMatchObject({ inflow: 0 });
    expect(result.groups[1].categories[0]).toMatchObject({ activity: 0, available: 0 });
  });

  it("leaves Credit Overspending out of the Next-Month Warning (#226)", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockAssignments.mockResolvedValue([{ categoryId: "groceries", month, budgeted: 40_000 }] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "groceries", accountId: "visa", accountType: "CREDIT_CARD", month: "2026-03", amount: BigInt(-500_000) },
    ]);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-03", amount: BigInt(100_000), accountType: "" }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    // $460 of uncovered card spending is Credit Overspending, so next month is untouched.
    expect(result.groups[0].categories[0]).toMatchObject({ creditOverspending: 460_000, overspending: 0 });
    expect(result.readyToAssign.total).toBe(60_000);
    expect(result.nextMonthWarning).toBeNull();
  });

  it("keeps next month's uncategorized rows out of this month's figures (#226)", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockUncategorizedCount.mockResolvedValue(0);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "income", month: "2026-03", amount: BigInt(10_000), accountType: "" },
      // The wider bound reads next month for its income; this row must not count yet.
      { kind: "uncategorized", month: "2026-04", amount: BigInt(-90_000), accountId: "", accountType: "" },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toBeNull();
    expect(result.totals.overspending).toBe(0);
    expect(result.nextMonthWarning).toBeNull();
  });

  it("lowers Payment Category activity by an on-budget transfer into the card", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockAssignments.mockResolvedValue([{ categoryId: "groceries", month, budgeted: 100_000 }] as never);
    mockActivityByMonth.mockResolvedValue([
      {
        categoryId: "groceries",
        accountId: "visa",
        accountType: "CREDIT_CARD",
        month: "2026-03",
        amount: BigInt(-100_000),
      },
    ]);
    mockCardTransfers.mockResolvedValue([{ accountId: "visa", month: "2026-03", amount: BigInt(100_000) }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({ available: 0, creditOverspending: 0, overspending: 0 });
    expect(result.groups[1].categories[0]).toMatchObject({ activity: 0, available: 0 });
  });
});

describe("getBudgetMonthRows card balances (ADR 0042)", () => {
  const groups = [
    {
      id: "cc",
      name: "Credit Card Payments",
      systemKind: "CREDIT_CARD_PAYMENTS",
      categories: [
        {
          id: "pay-visa",
          name: "Visa",
          hidden: false,
          paymentForAccountId: "visa",
          months: [],
          transactions: [],
          targets: [],
          targetSnoozes: [],
        },
      ],
    },
  ];

  it("shows a card's starting debt as Underfunded in its Payment Category, without touching Ready to Assign", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockCardBalances.mockResolvedValue([{ accountId: "visa", balance: BigInt(-300_000) }]);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-03", amount: BigInt(500_000), accountType: "" }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({
      available: 0,
      target: null,
      need: { ask: 300_000, needed: 300_000, goal: { have: 0, amount: 300_000 } },
      status: "underfunded",
    });
    expect(result.totals).toMatchObject({ needed: 300_000, underfunded: 300_000, costToBeMe: 0 });
    expect(result.autoAssignCategories[0]).toMatchObject({ id: "pay-visa", needed: 300_000 });
    expect(result.readyToAssign.total).toBe(500_000);
  });

  it("reads each card's balance through the end of the viewed month", async () => {
    mockFindMany.mockResolvedValue(groups as never);

    await getBudgetMonthRows("budget-1", month, current);

    expect(mockCardBalances).toHaveBeenCalledTimes(1);
    expect(mockCardBalances.mock.calls[0]).toEqual(expect.arrayContaining(["budget-1", "2026-04-01"]));
  });

  it("is funded once Available covers what the card owes", async () => {
    mockFindMany.mockResolvedValue([
      { ...groups[0], categories: [{ ...groups[0].categories[0], months: [{ budgeted: 300_000 }] }] },
    ] as never);
    mockAssignments.mockResolvedValue([{ categoryId: "pay-visa", month, budgeted: 300_000 }] as never);
    mockCardBalances.mockResolvedValue([{ accountId: "visa", balance: BigInt(-300_000) }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({ available: 300_000, status: "funded", need: { needed: 0 } });
    expect(result.totals.needed).toBe(0);
  });

  it("shows no card balance in a past month, like YNAB", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockCardBalances.mockResolvedValue([{ accountId: "visa", balance: BigInt(-300_000) }]);

    const result = await getBudgetMonthRows("budget-1", month, new Date(Date.UTC(2026, 4, 1)));

    expect(mockCardBalances).not.toHaveBeenCalled();
    expect(result.groups[0].categories[0]).toMatchObject({ need: null, status: "none" });
  });

  it("lets a target on the Payment Category replace the card balance", async () => {
    mockFindMany.mockResolvedValue([
      {
        ...groups[0],
        categories: [
          {
            ...groups[0].categories[0],
            targets: [
              {
                kind: "SET_ASIDE",
                cadence: "MONTHLY",
                amount: 50_000,
                weekday: null,
                dueDay: null,
                dueDate: null,
                startMonth: month,
              },
            ],
          },
        ],
      },
    ] as never);
    mockCardBalances.mockResolvedValue([{ accountId: "visa", balance: BigInt(-300_000) }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.groups[0].categories[0]).toMatchObject({ need: { needed: 50_000 }, status: "underfunded" });
    expect(result.totals.needed).toBe(50_000);
  });
});

describe("getBudgetMonthRows cash advances and card-to-card transfers (ADR 0044)", () => {
  it("counts only payments from cash accounts toward a Payment Category's activity", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "cc",
        name: "Credit Card Payments",
        systemKind: "CREDIT_CARD_PAYMENTS",
        categories: [
          {
            id: "pay-visa",
            name: "Visa",
            hidden: false,
            paymentForAccountId: "visa",
            months: [],
            transactions: [],
            targets: [],
            targetSnoozes: [],
          },
        ],
      },
    ] as never);

    await getBudgetMonthRows("budget-1", month, current);

    const sql = (mockCardTransfers.mock.calls[0][0] as TemplateStringsArray).join("");
    expect(sql).toContain(`otherAccount."type" NOT IN ('CREDIT_CARD', 'LINE_OF_CREDIT')`);
    expect(sql).toContain(`t."amount" > 0`);
  });

  it("adds a cash advance to Ready to Assign as an inflow from a debt account", async () => {
    mockFindMany.mockResolvedValue([]);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-03", amount: BigInt(100_000), accountType: "" }]);
    mockDebtInflows.mockResolvedValue([
      { month: "2026-02", debtInflow: BigInt(20_000) },
      { month: "2026-03", debtInflow: BigInt(50_000) },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.readyToAssign).toMatchObject({ leftOver: 20_000, inflow: 100_000, debtInflow: 50_000, total: 170_000 });
    const sql = (mockDebtInflows.mock.calls[0][0] as TemplateStringsArray).join("");
    expect(sql).toContain(`sourceAccount."type" IN ('CREDIT_CARD', 'LINE_OF_CREDIT')`);
  });
});

describe("getBudgetMonthRows for a card in credit (ADR 0045)", () => {
  const groups = [
    {
      id: "group-1",
      name: "Everyday Expenses",
      systemKind: null,
      categories: [
        {
          id: "groceries",
          name: "Groceries",
          hidden: false,
          paymentForAccountId: null,
          months: [],
          transactions: [{ amount: -50_000 }],
          targets: [],
          targetSnoozes: [],
        },
      ],
    },
    {
      id: "cc",
      name: "Credit Card Payments",
      systemKind: "CREDIT_CARD_PAYMENTS",
      categories: [
        {
          id: "pay-visa",
          name: "Visa",
          hidden: false,
          paymentForAccountId: "visa",
          months: [],
          transactions: [],
          targets: [],
          targetSnoozes: [],
        },
      ],
    },
  ];
  const record = (partial: Record<string, unknown>) => ({
    parentId: null,
    accountId: "visa",
    month: "2026-03",
    categoryId: null,
    categoryKind: null,
    payeeName: null,
    isTransfer: false,
    otherType: null,
    otherOnBudget: null,
    ...partial,
  });

  it("spends the card's positive balance as cash and the rest as card spending", async () => {
    mockFindMany.mockResolvedValue(groups as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "groceries", accountId: "visa", accountType: "CREDIT_CARD", month: "2026-03", amount: BigInt(-50_000) },
    ]);
    // A 30 overpayment from checking put the card in credit, then a 50 purchase.
    mockCardTransfers.mockResolvedValue([{ accountId: "visa", month: "2026-03", amount: BigInt(30_000) }]);
    mockCardRows.mockResolvedValue([
      record({ id: "pay", amount: 30_000, isTransfer: true, otherType: "CHECKING", otherOnBudget: true }),
      record({ id: "buy", amount: -50_000, categoryId: "groceries" }),
    ]);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-03", amount: BigInt(100_000), accountType: "" }]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    // 30 of the purchase came from the card's own money: cash overspending, red.
    expect(result.groups[0].categories[0]).toMatchObject({
      activity: -50_000,
      available: -50_000,
      overspending: 30_000,
      creditOverspending: 20_000,
      status: "overspent",
    });
    // The overpayment makes the Payment Category red, and its surplus is an inflow from a debt account.
    expect(result.groups[1].categories[0]).toMatchObject({ activity: -30_000, available: -30_000 });
    expect(result.readyToAssign).toMatchObject({ inflow: 100_000, debtInflow: 30_000, total: 130_000 });
  });

  it("reads the card rows in date order through the month after the loaded months", async () => {
    mockFindMany.mockResolvedValue(groups as never);

    await getBudgetMonthRows("budget-1", month, current);

    const [sql, ...values] = mockCardRows.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(sql.join("")).toContain(`ORDER BY t."accountId", t."date", t."createdAt", t.id`);
    expect(values).toEqual(expect.arrayContaining(["budget-1", "2026-05-01"]));
  });
});

describe("getBudgetMonthRows' Ready to Assign (ADR 0008, ADR 0009)", () => {
  const groupWith = (...categories: { id: string; hidden: boolean }[]) => [
    {
      id: "group-1",
      name: "Everyday Expenses",
      categories: categories.map((c) => ({
        ...c,
        name: c.id,
        months: [],
        transactions: [],
        targets: [],
        targetSnoozes: [],
      })),
    },
  ];

  it("reads only this budget's on-budget Inflow: Ready to Assign and uncategorized rows, through next month for the warning", async () => {
    mockFindMany.mockResolvedValue(groupWith({ id: "rent", hidden: false }) as never);

    await getBudgetMonthRows("budget-1", month, current);

    const [sql, ...values] = mockReadyToAssignRows.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const text = sql.join("?");
    expect(text).toContain('a."budgetId" = ?');
    expect(text).toContain('a."onBudget" = true');
    // On↔on Transfers and negative card Starting Balances stay out (ADR 0007 / ADR 0010).
    // The tagged template keeps newlines, so assert the clauses separately.
    expect(text).toContain('t."categoryId" IS NULL AND t."transferTransactionId" IS NULL');
    expect(text).toContain(`c."systemKind" = 'READY_TO_ASSIGN'`);
    expect(text).toContain(`p."name" = 'Starting Balance'`);
    // Only a negative card Starting Balance stays out (ADR 0010).
    expect(text).toContain(`p."name" = 'Starting Balance'\n          AND t."amount" < 0`);
    // …and a kept one is reported without its card, so it never reads as a refund.
    expect(text).toContain(`t."categoryId" IS NULL AND p."name" IS DISTINCT FROM 'Starting Balance'`);
    // A split parent has no category but isn't Uncategorized; its lines carry the money (#244).
    expect(text).toContain('NOT EXISTS (\n          SELECT 1 FROM "Transaction" line WHERE line."parentTransactionId" = t.id');
    // Income bound is month+2 so next month's inflow is available for #226;
    // assignedAfter still starts at next month.
    expect(values).toEqual(["budget-1", "2026-05-01"]);
    expect(mockAssignedLater).toHaveBeenCalledWith({
      where: { categoryId: { in: ["rent"] }, month: { gte: nextMonth } },
      _sum: { budgeted: true },
    });
  });

  it("combines income, hidden categories' overspending, Uncategorized and later assignments", async () => {
    mockFindMany.mockResolvedValue(
      groupWith({ id: "rent", hidden: false }, { id: "old", hidden: true }) as never,
    );
    mockAssignments.mockResolvedValue([
      { categoryId: "rent", month, budgeted: 60_000 },
    ] as never);
    // The hidden category overspent by $5 in February.
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "old", month: "2026-02", amount: BigInt(-5_000) },
    ] as never);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "income", month: "2026-02", amount: BigInt(100_000) },
      { kind: "income", month: "2026-03", amount: BigInt(10_000) },
      // Uncategorized spending in February overspends too.
      { kind: "uncategorized", month: "2026-02", amount: BigInt(-2_000) },
    ]);
    mockAssignedLater.mockResolvedValue({ _sum: { budgeted: 8_000 } } as never);

    const { readyToAssign } = await getBudgetMonthRows("budget-1", month, current);

    expect(readyToAssign).toEqual({
      leftOver: 100_000,
      inflow: 10_000,
      overspent: 7_000,
      assigned: 60_000,
      assignedFuture: 8_000,
      total: 35_000,
      state: "positive",
    });
  });

  it("warns when this month's Ready to Assign is fine but next month starts negative (#226)", async () => {
    mockFindMany.mockResolvedValue(
      groupWith({ id: "food", hidden: false }, { id: "gas", hidden: true }) as never,
    );
    // $100 income, $50 assigned → $50 Ready to Assign; Food overspent $200.
    mockAssignments.mockResolvedValue([{ categoryId: "food", month, budgeted: 50_000 }] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "food", month: "2026-03", amount: BigInt(-250_000) },
      { categoryId: "gas", month: "2026-03", amount: BigInt(-10_000) },
    ] as never);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "income", month: "2026-03", amount: BigInt(100_000) },
      { kind: "uncategorized", month: "2026-03", amount: BigInt(-5_000) },
    ]);

    const { readyToAssign, nextMonthWarning: warning } = await getBudgetMonthRows(
      "budget-1",
      month,
      current,
    );

    expect(readyToAssign.total).toBe(50_000);
    // Food $200 + Gas $10 + Uncategorized $5 = $215 → next month −$165.
    expect(warning).toEqual({
      nextMonthReadyToAssign: -165_000,
      cashOverspending: 215_000,
      categories: [
        { id: "food", name: "food", overspending: 200_000 },
        { id: "gas", name: "gas", overspending: 10_000 },
        { id: null, name: "Uncategorized", overspending: 5_000 },
      ],
      moreCount: 0,
    });
  });

  it("counts next month's income in the warning without changing this month's Ready to Assign (#226)", async () => {
    mockFindMany.mockResolvedValue(groupWith({ id: "food", hidden: false }) as never);
    mockAssignments.mockResolvedValue([{ categoryId: "food", month, budgeted: 50_000 }] as never);
    mockActivityByMonth.mockResolvedValue([{ categoryId: "food", month: "2026-03", amount: BigInt(-250_000) }] as never);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "income", month: "2026-03", amount: BigInt(100_000) },
      { kind: "income", month: "2026-04", amount: BigInt(30_000) },
    ]);

    const { readyToAssign, nextMonthWarning: warning } = await getBudgetMonthRows("budget-1", month, current);

    // $50 − $200 overspent + $30 income dated next month = −$120.
    expect(readyToAssign).toMatchObject({ inflow: 100_000, total: 50_000 });
    expect(warning?.nextMonthReadyToAssign).toBe(-120_000);
  });

  it("hides the Next-Month Warning in a past month even when next would be negative", async () => {
    const past = new Date(Date.UTC(2026, 1, 1)); // Feb
    mockFindMany.mockResolvedValue(groupWith({ id: "food", hidden: false }) as never);
    mockAssignments.mockResolvedValue([{ categoryId: "food", month: past, budgeted: 50_000 }] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "food", month: "2026-02", amount: BigInt(-250_000) },
    ] as never);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "income", month: "2026-02", amount: BigInt(100_000) },
    ]);

    const { nextMonthWarning: warning } = await getBudgetMonthRows("budget-1", past, current);

    expect(warning).toBeNull();
  });
});

describe("getBudgetMonthRows' Auto-Assign inputs (#219)", () => {
  const group = [
    {
      id: "group-1",
      name: "Everyday Expenses",
      categories: [{ id: "food", name: "food", hidden: false, months: [], transactions: [], targets: [], targetSnoozes: [] }],
    },
  ];

  it("gives each category its 12-month history and where it starts", async () => {
    mockFindMany.mockResolvedValue(group as never);
    // Assigned from January; spending from December. March is the viewed month.
    mockAssignments.mockResolvedValue([
      { categoryId: "food", month: new Date(Date.UTC(2026, 0, 1)), budgeted: 30_000 },
      { categoryId: "food", month: new Date(Date.UTC(2026, 1, 1)), budgeted: 45_000 },
    ] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "food", month: "2025-12", amount: BigInt(-10_000) },
      { categoryId: "food", month: "2026-02", amount: BigInt(4_000) },
    ]);

    const { autoAssignCategories } = await getBudgetMonthRows("budget-1", month, current);

    // Window: Mar 2025 … Feb 2026, so Dec is index 9, Jan 10, Feb 11.
    expect(autoAssignCategories[0].history).toEqual({
      assigned: [...Array(10).fill(0), 30_000, 45_000],
      // February had more in than out, so it counts as $0 spent.
      spent: [...Array(9).fill(0), 10_000, 0, 0],
      firstAssigned: 10,
      firstActive: 9,
    });
  });

  it("in an earlier month, loads through the current one and limits Auto-Assign to the lowest Ready to Assign from there (#163)", async () => {
    mockFindMany.mockResolvedValue(group as never);
    const may = new Date(Date.UTC(2026, 4, 1));
    // $100 of income in January; $30 assigned in March (viewed) and $50 in May.
    mockAssignments.mockResolvedValue([
      { categoryId: "food", month, budgeted: 30_000 },
      { categoryId: "food", month: may, budgeted: 50_000 },
    ] as never);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-01", amount: BigInt(100_000) }]);

    const { readyToAssign, autoAssignLimit } = await getBudgetMonthRows("budget-1", month, may);

    // March shows its own $70, but May is down to $20, so only $20 can be added.
    expect(readyToAssign.total).toBe(70_000);
    expect(autoAssignLimit).toBe(20_000);
    expect(mockAssignments).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ month: { lt: new Date(Date.UTC(2026, 5, 1)) } }) }),
    );
  });

  it("in the current month, the limit is Ready to Assign", async () => {
    mockFindMany.mockResolvedValue(group as never);
    mockReadyToAssignRows.mockResolvedValue([{ kind: "income", month: "2026-03", amount: BigInt(40_000) }]);
    const { readyToAssign, autoAssignLimit } = await getBudgetMonthRows("budget-1", month, current);
    expect(autoAssignLimit).toBe(readyToAssign.total);
    expect(autoAssignLimit).toBe(40_000);
  });
});

describe("getBudgetMonthRows' Uncategorized row (#225)", () => {
  const group = [
    {
      id: "group-1",
      name: "Everyday Expenses",
      categories: [{ id: "rent", name: "Rent", hidden: false, months: [], transactions: [], targets: [], targetSnoozes: [] }],
    },
  ];

  it("counts the month the way the uncategorized list does", async () => {
    mockFindMany.mockResolvedValue(group as never);

    await getBudgetMonthRows("budget-1", month, current);

    expect(mockUncategorizedCount).toHaveBeenCalledWith({
      where: {
        account: { budgetId: "budget-1" },
        NOT: { payee: { name: STARTING_BALANCE_PAYEE } },
        categoryId: null,
        // Off-budget rows never need a category (ADR 0051).
        AND: [{ account: { onBudget: true } }],
        date: {
          gte: new Date("2026-03-01T00:00:00.000Z"),
          lte: new Date("2026-03-31T23:59:59.999Z"),
        },
        // #244: a split parent isn't counted; its uncategorized lines are.
        splitLines: { none: {} },
      },
    });
  });

  it("hides the row when nothing needs a category and Available is zero", async () => {
    mockFindMany.mockResolvedValue(group as never);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toBeNull();
  });

  it("shows the row when this month's transactions net to zero", async () => {
    mockFindMany.mockResolvedValue(group as never);
    mockUncategorizedCount.mockResolvedValue(2);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toEqual({ activity: 0, available: 0, count: 2, cashOverspending: 0, creditOverspending: 0 });
  });

  it("carries a positive Available into a later month and does not treat it as income", async () => {
    mockFindMany.mockResolvedValue(group as never);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "uncategorized", month: "2026-01", amount: BigInt(30_000) },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toEqual({ activity: 0, available: 30_000, count: 0, cashOverspending: 0, creditOverspending: 0 });
    expect(result.readyToAssign).toMatchObject({ inflow: 0, total: 0 });
    expect(result.totals.overspending).toBe(0);
  });

  it("adds this month's cash overspending to the plan total, and keeps the row out of Move Money and Auto-Assign", async () => {
    mockFindMany.mockResolvedValue(group as never);
    mockUncategorizedCount.mockResolvedValue(1);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "uncategorized", month: "2026-03", amount: BigInt(-4_000) },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toEqual({
      activity: -4_000,
      available: -4_000,
      count: 1,
      cashOverspending: 4_000,
      creditOverspending: 0,
    });
    expect(result.totals.overspending).toBe(4_000);
    // Overspending comes out of next month's Ready to Assign, not this one.
    expect(result.readyToAssign.overspent).toBe(0);
    const optionIds = result.categoryOptions.flatMap((g) => g.categories.map((c) => c.id));
    expect(optionIds).toEqual(["rent"]);
    expect(optionIds).not.toContain(UNCATEGORIZED);
    expect(result.autoAssignCategories.map((c) => c.id)).toEqual(["rent"]);
  });

  it("resets last month's overspending, so a quiet month hides the row", async () => {
    mockFindMany.mockResolvedValue(group as never);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "uncategorized", month: "2026-02", amount: BigInt(-4_000) },
    ]);

    const result = await getBudgetMonthRows("budget-1", month, current);

    expect(result.uncategorized).toBeNull();
    expect(result.readyToAssign.overspent).toBe(4_000);
    expect(result.totals.overspending).toBe(0);
  });
});

describe("getBudgetMonthRows' Month Summary (#227)", () => {
  const category = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    name: id,
    hidden: false,
    paymentForAccountId: null,
    months: [],
    transactions: [],
    targets: [],
    targetSnoozes: [],
    ...overrides,
  });

  it("sums every category, hidden ones and Payment Categories, plus Uncategorized", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Everyday Expenses",
        systemKind: null,
        categories: [
          category("groceries", { months: [{ budgeted: 40_000 }], transactions: [{ amount: -100_000 }] }),
          category("old", { hidden: true }),
        ],
      },
      {
        id: "cc",
        name: "Credit Card Payments",
        systemKind: "CREDIT_CARD_PAYMENTS",
        categories: [category("pay-visa", { paymentForAccountId: "visa" })],
      },
    ] as never);
    mockAssignments.mockResolvedValue([
      // The hidden category keeps $15 from January.
      { categoryId: "old", month: new Date(Date.UTC(2026, 0, 1)), budgeted: 15_000 },
      { categoryId: "groceries", month, budgeted: 40_000 },
    ] as never);
    mockActivityByMonth.mockResolvedValue([
      { categoryId: "groceries", accountId: "visa", accountType: "CREDIT_CARD", month: "2026-03", amount: BigInt(-100_000) },
    ]);
    mockReadyToAssignRows.mockResolvedValue([
      { kind: "income", month: "2026-01", amount: BigInt(200_000), accountType: "", accountId: "" },
      // $5 uncategorized cash inflow in February carries over; $8 cash spent in March.
      { kind: "uncategorized", month: "2026-02", amount: BigInt(5_000), accountType: "CHECKING", accountId: "checking" },
      { kind: "uncategorized", month: "2026-03", amount: BigInt(-8_000), accountType: "CHECKING", accountId: "checking" },
    ]);

    const { monthSummary, totals } = await getBudgetMonthRows("budget-1", month, current);

    expect(monthSummary).toEqual({
      carriedOver: 15_000 + 5_000,
      assigned: 40_000,
      // Groceries −100, Visa's funded +40, Uncategorized −8.
      activity: -100_000 + 40_000 - 8_000,
      available: 20_000 + 40_000 - 68_000,
      cashOverspending: 3_000,
      creditOverspending: 60_000,
      underfunded: totals.underfunded,
      costToBeMe: totals.costToBeMe,
      nextMonthCostToBeMe: null,
      expectedIncome: null,
      expectedIncomeLeftOver: null,
    });
    expect(totals.underfunded).toBe(3_000);
  });

  it("shows next month's Cost to Be Me when a target starting then makes it higher", async () => {
    const target = (amount: number, startMonth: Date) => ({
      kind: "SET_ASIDE",
      cadence: "MONTHLY",
      amount,
      weekday: null,
      dueDay: null,
      dueDate: null,
      startMonth,
    });
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        systemKind: null,
        categories: [
          category("rent", { targets: [target(100_000, month)] }),
          category("gym", { targets: [target(30_000, nextMonth)] }),
        ],
      },
    ] as never);

    const { monthSummary } = await getBudgetMonthRows("budget-1", month, current);

    expect(monthSummary.costToBeMe).toBe(100_000);
    expect(monthSummary.nextMonthCostToBeMe).toBe(130_000);
  });

  it("compares the Expected Income in effect with Cost to Be Me (#184, ADR 0016)", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "group-1",
        name: "Bills",
        systemKind: null,
        categories: [
          category("rent", {
            targets: [
              {
                kind: "SET_ASIDE",
                cadence: "MONTHLY",
                amount: 100_000,
                weekday: null,
                dueDay: null,
                dueDate: null,
                startMonth: month,
              },
            ],
          }),
        ],
      },
    ] as never);
    jest
      .mocked(prisma.budget.findUniqueOrThrow)
      .mockResolvedValue({ currency: "USD", expectedIncomes: [{ startMonth: month, amount: 80_000 }] } as never);

    const { monthSummary } = await getBudgetMonthRows("budget-1", month, current);

    expect(monthSummary).toMatchObject({ costToBeMe: 100_000, expectedIncome: 80_000, expectedIncomeLeftOver: -20_000 });
    // Only the row in effect is loaded, with the currency.
    expect(prisma.budget.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: "budget-1" },
      select: {
        currency: true,
        expectedIncomes: {
          where: { startMonth: { lte: month } },
          orderBy: { startMonth: "desc" },
          take: 1,
          select: { startMonth: true, amount: true },
        },
      },
    });
  });
});
