import {
  archivedBudgetName,
  carryFromMonth,
  makeFreshStart,
  newRowId,
  planFreshStart,
  type FreshStartSource,
} from "@/lib/freshStart";

const DEC = new Date("2026-12-01T00:00:00Z");
const NOV = new Date("2026-11-01T00:00:00Z");
const JAN = new Date("2027-01-01T00:00:00Z");
const TODAY = new Date("2026-12-26T00:00:00Z");

function counter() {
  let n = 0;
  return () => `id-${++n}`;
}

function target(startMonth: Date, kind: "SET_ASIDE" | "NONE" = "SET_ASIDE", amount = 100_000) {
  return { startMonth, kind, cadence: kind === "NONE" ? null : ("MONTHLY" as const), amount, weekday: null, dueDay: null, dueDate: null, repeatMonths: null };
}

function source(overrides: Partial<FreshStartSource> = {}): FreshStartSource {
  return {
    groups: [
      {
        id: "g-inflow",
        name: "Inflow",
        sortOrder: -1,
        systemKind: "INFLOW",
        categories: [
          { id: "c-rta", name: "Inflow: Ready to Assign", sortOrder: 0, hidden: false, systemKind: "READY_TO_ASSIGN", paymentForAccountId: null, targets: [] },
        ],
      },
      {
        id: "g-bills",
        name: "Bills",
        sortOrder: 0,
        systemKind: null,
        categories: [
          { id: "c-rent", name: "Rent", sortOrder: 0, hidden: false, systemKind: null, paymentForAccountId: null, targets: [target(NOV)] },
          { id: "c-old", name: "Old gym", sortOrder: 1, hidden: true, systemKind: null, paymentForAccountId: null, targets: [] },
        ],
      },
      {
        id: "g-cards",
        name: "Credit Card Payments",
        sortOrder: 1,
        systemKind: "CREDIT_CARD_PAYMENTS",
        categories: [
          { id: "c-visa", name: "Visa", sortOrder: 0, hidden: false, systemKind: null, paymentForAccountId: "a-visa", targets: [] },
          { id: "c-amex", name: "Amex", sortOrder: 1, hidden: false, systemKind: null, paymentForAccountId: "a-amex-closed", targets: [] },
        ],
      },
    ],
    accounts: [
      { id: "a-checking", name: "Checking", type: "CHECKING", onBudget: true },
      { id: "a-visa", name: "Visa", type: "CREDIT_CARD", onBudget: true },
      { id: "a-house", name: "House", type: "OTHER", onBudget: false },
    ],
    payees: [
      { id: "p-landlord", name: "Landlord", hidden: false },
      { id: "p-start", name: "Starting Balance", hidden: false },
      { id: "p-old", name: "Old shop", hidden: true },
    ],
    renameRules: [{ payeeId: "p-landlord", kind: "CONTAINS", text: "LANDLORD LTD" }],
    flagNames: [{ color: "RED", name: "Reimburse" }],
    expectedIncomes: [{ startMonth: NOV, amount: 9_000_000 }],
    schedules: [
      {
        accountId: "a-checking",
        transferAccountId: null,
        payeeId: "p-landlord",
        categoryId: "c-rent",
        amount: -4_000_000,
        memo: "Rent",
        frequency: "MONTHLY",
        anchorDate: new Date("2026-01-01T00:00:00Z"),
        nextDate: JAN,
        createdById: "u-owner",
      },
      {
        accountId: "a-checking",
        transferAccountId: "a-amex-closed",
        payeeId: null,
        categoryId: null,
        amount: -500_000,
        memo: null,
        frequency: "MONTHLY",
        anchorDate: JAN,
        nextDate: JAN,
        createdById: "u-owner",
      },
    ],
    ...overrides,
  };
}

function plan(overrides: Partial<FreshStartSource> = {}) {
  return planFreshStart(source(overrides), { budgetId: "b-new", month: DEC, today: TODAY, newId: counter() });
}

describe("archivedBudgetName", () => {
  it("adds Archived and the day, in the Owner's language", () => {
    expect(archivedBudgetName("Home", TODAY)).toBe("Home (Archived 2026-12-26)");
    expect(archivedBudgetName("בית", TODAY, "he")).toBe("בית (בארכיון 2026-12-26)");
  });
});

describe("carryFromMonth", () => {
  const cleared = (row: { kind: string }) => row.kind === "NONE";

  it("moves the row in effect to start at the month and keeps later rows", () => {
    const rows = [target(new Date("2026-06-01T00:00:00Z"), "SET_ASIDE", 1), target(NOV, "SET_ASIDE", 2), target(JAN, "SET_ASIDE", 3)];
    expect(carryFromMonth(rows, DEC, cleared).map((r) => [r.startMonth.toISOString(), r.amount])).toEqual([
      [DEC.toISOString(), 2],
      [JAN.toISOString(), 3],
    ]);
  });

  it("leaves out a row in effect that clears the value", () => {
    expect(carryFromMonth([target(NOV), target(DEC, "NONE", 0)], DEC, cleared)).toEqual([]);
  });

  it("keeps only later rows when nothing is in effect yet", () => {
    expect(carryFromMonth([target(JAN)], DEC, cleared).map((r) => r.startMonth)).toEqual([JAN]);
  });
});

describe("planFreshStart", () => {
  it("copies open accounts with a zero balance and a zero Starting Balance dated today", () => {
    const p = plan();
    expect(p.accounts.map((a) => [a.name, a.type, a.onBudget, a.balance, a.budgetId])).toEqual([
      ["Checking", "CHECKING", true, 0, "b-new"],
      ["Visa", "CREDIT_CARD", true, 0, "b-new"],
      ["House", "OTHER", false, 0, "b-new"],
    ]);
    const rta = p.categories.find((c) => c.systemKind === "READY_TO_ASSIGN")!;
    const startPayee = p.payees.find((x) => x.name === "Starting Balance")!;
    expect(p.startingBalances).toHaveLength(3);
    for (const row of p.startingBalances) {
      expect(row).toMatchObject({ amount: 0, date: TODAY, payeeId: startPayee.id, memo: "Starting balance", cleared: "RECONCILED" });
    }
    expect(p.startingBalances.map((t) => t.categoryId)).toEqual([rta.id, rta.id, null]);
    expect(p.startingBalances.map((t) => t.accountId)).toEqual(p.accounts.map((a) => a.id));
  });

  it("copies groups and categories, hidden ones included, under the new budget", () => {
    const p = plan();
    expect(p.groups.map((g) => [g.name, g.systemKind, g.budgetId])).toEqual([
      ["Inflow", "INFLOW", "b-new"],
      ["Bills", null, "b-new"],
      ["Credit Card Payments", "CREDIT_CARD_PAYMENTS", "b-new"],
    ]);
    const bills = p.groups[1].id;
    expect(p.categories.filter((c) => c.categoryGroupId === bills).map((c) => [c.name, c.hidden])).toEqual([
      ["Rent", false],
      ["Old gym", true],
    ]);
  });

  it("keeps a Payment Category only for a card that comes across, pointed at the new card", () => {
    const p = plan();
    const payment = p.categories.filter((c) => c.paymentForAccountId);
    expect(payment.map((c) => c.name)).toEqual(["Visa"]);
    expect(payment[0].paymentForAccountId).toBe(p.accounts.find((a) => a.name === "Visa")!.id);
  });

  it("drops a Credit Card Payments group left with no categories", () => {
    const s = source();
    const p = plan({ accounts: s.accounts.filter((a) => a.id !== "a-visa") });
    expect(p.groups.map((g) => g.name)).not.toContain("Credit Card Payments");
  });

  it("carries targets and Expected Income from the current month on", () => {
    const p = plan();
    const rent = p.categories.find((c) => c.name === "Rent")!;
    expect(p.targets).toEqual([expect.objectContaining({ categoryId: rent.id, startMonth: DEC, kind: "SET_ASIDE", amount: 100_000 })]);
    expect(p.expectedIncomes).toEqual([expect.objectContaining({ budgetId: "b-new", startMonth: DEC, amount: 9_000_000 })]);
  });

  it("copies payees, rename rules and flag names", () => {
    const p = plan();
    expect(p.payees.map((x) => [x.name, x.hidden])).toEqual([
      ["Landlord", false],
      ["Starting Balance", false],
      ["Old shop", true],
    ]);
    const landlord = p.payees[0].id;
    expect(p.renameRules).toEqual([expect.objectContaining({ budgetId: "b-new", payeeId: landlord, kind: "CONTAINS", text: "LANDLORD LTD" })]);
    expect(p.flagNames).toEqual([{ budgetId: "b-new", color: "RED", name: "Reimburse" }]);
  });

  it("adds a Starting Balance payee when the old budget had none", () => {
    const p = plan({ payees: [{ id: "p-landlord", name: "Landlord", hidden: false }] });
    const added = p.payees.find((x) => x.name === "Starting Balance");
    expect(added).toBeDefined();
    expect(p.startingBalances.every((t) => t.payeeId === added!.id)).toBe(true);
  });

  it("moves schedules onto the new accounts, payees and categories, leaving out ones that touch a closed account", () => {
    const p = plan();
    const checking = p.accounts[0].id;
    const rent = p.categories.find((c) => c.name === "Rent")!.id;
    expect(p.schedules).toEqual([
      expect.objectContaining({
        budgetId: "b-new",
        accountId: checking,
        transferAccountId: null,
        payeeId: p.payees[0].id,
        categoryId: rent,
        amount: -4_000_000,
        nextDate: JAN,
        createdById: "u-owner",
      }),
    ]);
  });

  it("refuses a budget with no Ready to Assign category", () => {
    const s = source();
    expect(() => plan({ groups: s.groups.filter((g) => g.systemKind !== "INFLOW") })).toThrow();
  });
});

describe("newRowId", () => {
  it("is cuid-shaped and different each time", () => {
    const a = newRowId();
    expect(a).toMatch(/^c[0-9a-z]{24}$/);
    expect(newRowId()).not.toBe(a);
  });
});

describe("makeFreshStart", () => {
  function mockTx() {
    const calls: string[] = [];
    // Every method not given is a recorded jest.fn, made once per name.
    const model = (name: string, extra: Record<string, jest.Mock> = {}) =>
      new Proxy(extra, {
        get: (target, op: string) => {
          target[op] ??= jest.fn(async (args?: unknown) => {
            calls.push(`${name}.${op}`);
            return op.startsWith("find") ? [] : args;
          });
          return target[op];
        },
      }) as Record<string, jest.Mock>;
    const s = source();
    const tx = {
      categoryGroup: model("categoryGroup", { findMany: jest.fn(async () => s.groups) }),
      account: model("account", { findMany: jest.fn(async () => s.accounts) }),
      payee: model("payee", { findMany: jest.fn(async () => s.payees) }),
      payeeRenameRule: model("payeeRenameRule", { findMany: jest.fn(async () => s.renameRules) }),
      budgetFlagName: model("budgetFlagName", { findMany: jest.fn(async () => s.flagNames) }),
      expectedIncome: model("expectedIncome", { findMany: jest.fn(async () => s.expectedIncomes) }),
      scheduledTransaction: model("scheduledTransaction", { findMany: jest.fn(async () => s.schedules) }),
      budgetMembership: model("budgetMembership", {
        findMany: jest.fn(async () => [{ userId: "u-collab" }]),
      }),
      budget: model("budget", {
        create: jest.fn(async () => {
          calls.push("budget.create");
          return { id: "b-new" };
        }),
      }),
      categoryTarget: model("categoryTarget"),
      category: model("category"),
      transaction: model("transaction"),
      invite: model("invite"),
      user: model("user"),
      auditEntry: model("auditEntry"),
    };
    return { tx, calls };
  }

  const budget = { id: "b-old", name: "Home", currency: "ILS", ownerId: "u-owner" };
  const now = new Date("2026-12-26T09:00:00Z");

  it("archives the old budget before creating the new one in the same currency", async () => {
    const { tx, calls } = mockTx();
    await makeFreshStart(tx as never, { budget, name: "Home", actorId: "u-owner", locale: "en", now, month: DEC, today: TODAY });

    expect(calls.indexOf("budget.update")).toBeLessThan(calls.indexOf("budget.create"));
    expect(tx.budget.update).toHaveBeenCalledWith({
      where: { id: "b-old" },
      data: { name: "Home (Archived 2026-12-26)", archivedAt: now },
    });
    expect(tx.budget.create).toHaveBeenCalledWith({ data: { name: "Home", currency: "ILS", ownerId: "u-owner" } });
  });

  it("moves schedules, Collaborators, Invites and default marks to the new budget", async () => {
    const { tx } = mockTx();
    await makeFreshStart(tx as never, { budget, name: "Home 2027", actorId: "u-owner", locale: "en", now, month: DEC, today: TODAY });

    expect(tx.scheduledTransaction.deleteMany).toHaveBeenCalledWith({ where: { budgetId: "b-old" } });
    expect(tx.budgetMembership.createMany).toHaveBeenCalledWith({ data: [{ budgetId: "b-new", userId: "u-collab" }] });
    expect(tx.invite.updateMany).toHaveBeenCalledWith({ where: { budgetId: "b-old" }, data: { budgetId: "b-new" } });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { defaultBudgetId: "b-old" },
      data: { defaultBudgetId: "b-new" },
    });
  });

  it("audits the archive and the new budget, each naming the other", async () => {
    const { tx } = mockTx();
    await makeFreshStart(tx as never, { budget, name: "Home", actorId: "u-owner", locale: "en", now, month: DEC, today: TODAY });

    expect(tx.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        budgetId: "b-old",
        action: "archived",
        changes: expect.objectContaining({ freshStartInto: [null, "b-new"] }),
      }),
    });
    expect(tx.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        budgetId: "b-new",
        action: "fresh start",
        changes: expect.objectContaining({ freshStartOf: [null, "b-old"] }),
      }),
    });
  });
});
