import { UserError } from "@/lib/userError";
import {
  formatRatePercent,
  isLoanAccountType,
  loanStartingBalance,
  parseLoanDetails,
  parseRatePercent,
} from "./loans";

describe("isLoanAccountType (ADR 0050)", () => {
  it("is true for YNAB's six loan types only", () => {
    for (const type of ["MORTGAGE", "AUTO_LOAN", "STUDENT_LOAN", "PERSONAL_LOAN", "MEDICAL_DEBT", "OTHER_DEBT"]) {
      expect(isLoanAccountType(type)).toBe(true);
    }
    for (const type of ["CHECKING", "CREDIT_CARD", "LINE_OF_CREDIT", "OTHER", "LIABILITY"]) {
      expect(isLoanAccountType(type)).toBe(false);
    }
  });
});

describe("parseRatePercent", () => {
  it("reads a percent in thousandths of a percent", () => {
    expect(parseRatePercent("4.25")).toBe(4250);
    expect(parseRatePercent(" 0 ")).toBe(0);
    expect(parseRatePercent("3.125")).toBe(3125);
    expect(parseRatePercent("100")).toBe(100_000);
  });

  it("refuses an empty, negative, over-precise or over-100 rate", () => {
    for (const input of ["", undefined, "-1", "4.2555", "100.001", "abc", "1e2"]) {
      expect(parseRatePercent(input)).toBeNull();
    }
  });

  it("formats a stored rate back as the percent typed", () => {
    expect(formatRatePercent(4250)).toBe("4.25");
    expect(formatRatePercent(0)).toBe("0");
  });
});

describe("parseLoanDetails", () => {
  it("reads the rate, payment and, on a mortgage, escrow", () => {
    expect(
      parseLoanDetails("MORTGAGE", { interestRate: "4.5", minimumPayment: "1500", escrow: "300" }),
    ).toEqual({ interestRate: 4500, minimumPayment: 1_500_000, escrow: 300_000 });
  });

  it("defaults the payment and escrow to zero, and stores no escrow off a mortgage", () => {
    expect(parseLoanDetails("AUTO_LOAN", { interestRate: "6", escrow: "50" })).toEqual({
      interestRate: 6000,
      minimumPayment: 0,
      escrow: 0,
    });
  });

  it("requires a rate, and refuses a negative payment or escrow over the payment", () => {
    expect(() => parseLoanDetails("PERSONAL_LOAN", { interestRate: "" })).toThrow(UserError);
    expect(() => parseLoanDetails("PERSONAL_LOAN", { interestRate: "5", minimumPayment: "-1" })).toThrow(
      UserError,
    );
    expect(() =>
      parseLoanDetails("MORTGAGE", { interestRate: "5", minimumPayment: "100", escrow: "200" }),
    ).toThrow(UserError);
  });
});

describe("loanStartingBalance", () => {
  it("stores what's owed as a negative balance, whatever sign was typed", () => {
    expect(loanStartingBalance(250_000_000)).toBe(-250_000_000);
    expect(loanStartingBalance(-250_000_000)).toBe(-250_000_000);
  });
});
