import { findPayeeNameClash, isLockedPayeeName, planCombine } from "./payeeManagement";
import { RECONCILIATION_ADJUSTMENT_PAYEE, STARTING_BALANCE_PAYEE } from "./payees";

const amazon = { id: "p1", name: "Amazon" };
const amzn = { id: "p2", name: "AMZN Mktp" };
const starting = { id: "p3", name: STARTING_BALANCE_PAYEE };
const payees = [amazon, amzn, starting];

describe("isLockedPayeeName (ADR 0020)", () => {
  it("locks both built-in payees, whatever the case or spacing", () => {
    expect(isLockedPayeeName(STARTING_BALANCE_PAYEE)).toBe(true);
    expect(isLockedPayeeName(RECONCILIATION_ADJUSTMENT_PAYEE)).toBe(true);
    expect(isLockedPayeeName("  starting balance ")).toBe(true);
  });

  it("leaves every other payee open", () => {
    expect(isLockedPayeeName("Amazon")).toBe(false);
    expect(isLockedPayeeName("Starting Balances")).toBe(false);
  });
});

describe("findPayeeNameClash", () => {
  it("finds another payee with the same name, trimmed and in any case", () => {
    expect(findPayeeNameClash(payees, "p2", "  amazon ")).toBe(amazon);
  });

  it("ignores the payee being renamed itself", () => {
    expect(findPayeeNameClash(payees, "p1", "AMAZON")).toBeNull();
  });

  it("returns null for a new name", () => {
    expect(findPayeeNameClash(payees, "p1", "Amazon Prime")).toBeNull();
  });
});

describe("planCombine", () => {
  it("keeps the chosen payee and removes the others", () => {
    expect(planCombine(payees, "p1", ["p1", "p2"])).toEqual({ ok: true, keep: amazon, removed: [amzn] });
  });

  it("counts a repeated id once", () => {
    expect(planCombine(payees, "p1", ["p1", "p1"])).toEqual({ ok: false, reason: "tooFew" });
  });

  it("refuses a kept payee that wasn't chosen", () => {
    expect(planCombine(payees, "p1", ["p2", "p3"])).toEqual({ ok: false, reason: "keepNotSelected" });
  });

  it("refuses an id that isn't one of the Budget's payees", () => {
    expect(planCombine(payees, "p1", ["p1", "other-budget"])).toEqual({ ok: false, reason: "notFound" });
  });

  it("refuses a built-in payee on either side", () => {
    expect(planCombine(payees, "p1", ["p1", "p3"])).toEqual({ ok: false, reason: "locked" });
    expect(planCombine(payees, "p3", ["p3", "p1"])).toEqual({ ok: false, reason: "locked" });
  });
});
