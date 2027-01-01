import {
  ACCOUNT_TYPE_GROUPS,
  ACCOUNT_TYPES,
  accountTypeChangeError,
  accountTypeGroup,
  isDebtAccountType,
  isOnBudgetType,
} from "./accountTypes";

describe("isDebtAccountType", () => {
  it("is true for Credit Card and Line of Credit", () => {
    expect(isDebtAccountType("CREDIT_CARD")).toBe(true);
    expect(isDebtAccountType("LINE_OF_CREDIT")).toBe(true);
  });

  it("is false for every other account type", () => {
    for (const type of ACCOUNT_TYPES) {
      if (type === "CREDIT_CARD" || type === "LINE_OF_CREDIT") continue;
      expect(isDebtAccountType(type)).toBe(false);
    }
  });
});

describe("accountTypeChangeError", () => {
  it("locks the type once the account has a transaction, and allows an unchanged type", () => {
    expect(accountTypeChangeError(true, "CHECKING", "CREDIT_CARD")).toEqual({ key: "accountTypeLocked" });
    expect(accountTypeChangeError(true, "CREDIT_CARD", "CREDIT_CARD")).toBeNull();
    expect(accountTypeChangeError(false, "CHECKING", "CREDIT_CARD")).toBeNull();
  });
});

describe("account type groups (ADR 0050)", () => {
  it("puts every type in exactly one of YNAB's groups", () => {
    const grouped = ACCOUNT_TYPE_GROUPS.flatMap((g) => [...g.types]);
    expect([...grouped].sort()).toEqual([...ACCOUNT_TYPES].sort());
  });

  it("puts Cash and Credit types on budget, and loans, Asset and Liability off", () => {
    for (const type of ["CHECKING", "SAVINGS", "CASH", "CREDIT_CARD", "LINE_OF_CREDIT"]) {
      expect(isOnBudgetType(type)).toBe(true);
    }
    for (const type of ["OTHER", "LIABILITY", "MORTGAGE", "AUTO_LOAN", "OTHER_DEBT"]) {
      expect(isOnBudgetType(type)).toBe(false);
    }
    expect(accountTypeGroup("LIABILITY")).toBe("tracking");
    expect(accountTypeGroup("STUDENT_LOAN")).toBe("loans");
  });
});
