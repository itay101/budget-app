import { defaultGoalMonth, goalTarget, readGoal, readGoals, type GoalDraft } from "./statementGoals";

const today = new Date(Date.UTC(2026, 11, 27));
const draft = (change: Partial<GoalDraft> = {}): GoalDraft => ({
  id: 1,
  kind: "emergencyFund",
  name: "",
  amount: "5000",
  month: "2027-12",
  ...change,
});

describe("readGoal", () => {
  it("reads an amount in milliunits and the month as its UTC first", () => {
    expect(readGoal(draft({ amount: "5,000.50" }), today)).toEqual({
      kind: "emergencyFund",
      name: null,
      amount: 5_000_500,
      dueMonth: new Date(Date.UTC(2027, 11, 1)),
    });
  });

  it("needs an amount above zero, a month from this one on, and a name for Other", () => {
    expect(readGoal(draft({ amount: "" }), today)).toBeNull();
    expect(readGoal(draft({ amount: "0" }), today)).toBeNull();
    expect(readGoal(draft({ month: "2026-11" }), today)).toBeNull();
    expect(readGoal(draft({ month: "2026-12" }), today)).not.toBeNull();
    expect(readGoal(draft({ kind: "other", name: "  " }), today)).toBeNull();
    expect(readGoal(draft({ kind: "other", name: " New bike " }), today)).toMatchObject({ name: "New bike" });
  });
});

describe("readGoals", () => {
  it("is every goal, or null while any is incomplete", () => {
    expect(readGoals([], today)).toEqual([]);
    expect(readGoals([draft(), draft({ id: 2, amount: "" })], today)).toBeNull();
  });
});

describe("defaultGoalMonth / goalTarget", () => {
  it("starts a goal a year out and makes it a dated Have a balance of", () => {
    expect(defaultGoalMonth(today)).toBe("2027-12");
    const goal = readGoal(draft(), today)!;
    expect(goalTarget(goal)).toEqual({
      kind: "BALANCE",
      cadence: null,
      amount: 5_000_000,
      weekday: null,
      dueDay: null,
      dueDate: new Date(Date.UTC(2027, 11, 1)),
    });
  });
});
