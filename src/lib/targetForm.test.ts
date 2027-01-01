import {
  behaviorChoices,
  behaviorLabel,
  draftFrom,
  paymentEditorKinds,
  targetFields,
  withCadence,
  withRepeat,
  type TargetDraft,
} from "./targetForm";
import { parseTargetInput, type Target } from "./targets";

// #171. Amounts in milliunits.
const utc = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m - 1, d));

function target(partial: Partial<Target> & Pick<Target, "kind">): Target {
  return { cadence: null, amount: 0, weekday: null, dueDay: null, dueDate: null, ...partial };
}

describe("draftFrom", () => {
  it("is a blank monthly Set aside, due the last day, without a target", () => {
    expect(draftFrom(null)).toMatchObject({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: "", dueDay: "31" });
    expect(draftFrom(target({ kind: "NONE" }))).toMatchObject({ kind: "SET_ASIDE", amount: "" });
  });

  it("fills a monthly target's amount and due day", () => {
    const draft = draftFrom(target({ kind: "REFILL", cadence: "MONTHLY", amount: 400500, dueDay: 15 }));
    expect(draft).toMatchObject({ kind: "REFILL", cadence: "MONTHLY", amount: "400.5", dueDay: "15", dueDate: "", dueMonth: "" });
  });

  it("fills a weekly target's weekday", () => {
    expect(draftFrom(target({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: 1000, weekday: 0 })).weekday).toBe("0");
  });

  it("fills a yearly target's due date", () => {
    const draft = draftFrom(target({ kind: "SET_ASIDE", cadence: "YEARLY", amount: 1000, dueDate: utc(2027, 3, 15) }));
    expect(draft).toMatchObject({ cadence: "YEARLY", dueDate: "2027-03-15", dueMonth: "" });
  });

  it("shows Have a balance under Custom with no repeat, dated or not (ADR 0049)", () => {
    expect(draftFrom(target({ kind: "BALANCE", amount: 1000, dueDate: utc(2027, 6) }))).toMatchObject({
      kind: "BALANCE",
      cadence: "CUSTOM",
      repeat: false,
      dueDate: "2027-06-01",
    });
    expect(draftFrom(target({ kind: "BALANCE", amount: 1000 }))).toMatchObject({ kind: "BALANCE", cadence: "CUSTOM", dueDate: "" });
  });

  it("shows a custom repeat in months, or in years when it's whole years", () => {
    const every = (repeatMonths: number | null) =>
      draftFrom(target({ kind: "SET_ASIDE", cadence: "CUSTOM", amount: 1000, dueDate: utc(2027, 3, 15), repeatMonths }));
    expect(every(6)).toMatchObject({ cadence: "CUSTOM", dueDate: "2027-03-15", repeat: true, repeatEvery: "6", repeatUnit: "MONTHS" });
    expect(every(24)).toMatchObject({ repeat: true, repeatEvery: "2", repeatUnit: "YEARS" });
    expect(every(null)).toMatchObject({ repeat: false });
  });
});

describe("the editor's choices (ADR 0049)", () => {
  const custom: TargetDraft = { ...draftFrom(null), cadence: "CUSTOM" };

  it("offers Set aside another and Refill up to on a repeating tab", () => {
    expect(behaviorChoices(draftFrom(null)).map((c) => c.kind)).toEqual(["SET_ASIDE", "REFILL"]);
    expect(behaviorLabel(draftFrom(null))).toBe("MONTHLY");
    expect(behaviorChoices({ ...custom, repeat: true }).map((c) => c.message)).toEqual(["setAsideAnother", "refillUpTo"]);
    expect(behaviorLabel({ ...custom, repeat: true })).toBe("REPEAT");
  });

  it("adds Have a balance of to a custom target that doesn't repeat", () => {
    expect(behaviorChoices(custom).map((c) => c.message)).toEqual(["setAside", "fillUpTo", "haveBalance"]);
    expect(behaviorLabel(custom)).toBe("ONCE");
  });

  it("makes Have a balance of a Set aside on another tab or once it repeats", () => {
    const balance: TargetDraft = { ...custom, kind: "BALANCE" };
    expect(withCadence(balance, "YEARLY")).toMatchObject({ cadence: "YEARLY", kind: "SET_ASIDE" });
    expect(withRepeat(balance, true)).toMatchObject({ repeat: true, kind: "SET_ASIDE" });
    expect(withCadence({ ...custom, kind: "REFILL" }, "WEEKLY").kind).toBe("REFILL");
  });
});

describe("targetFields", () => {
  const base: TargetDraft = { ...draftFrom(null), amount: "50", weekday: "3", dueDay: "9", dueDate: "2027-01-02", dueMonth: "2027-05" };

  it("sends only the field the cadence uses", () => {
    expect(targetFields({ ...base, cadence: "WEEKLY" })).toEqual({
      kind: "SET_ASIDE", amount: "50", cadence: "WEEKLY", weekday: "3", dueDay: undefined, dueDate: undefined,
      repeatEvery: undefined, repeatUnit: undefined,
    });
    expect(targetFields({ ...base, cadence: "MONTHLY" })).toMatchObject({ dueDay: "9", weekday: undefined });
    expect(targetFields({ ...base, kind: "REFILL", cadence: "YEARLY" })).toMatchObject({ kind: "REFILL", dueDate: "2027-01-02" });
  });

  it("sends a balance as BALANCE, dated by its due date's month or not", () => {
    expect(targetFields({ ...base, cadence: "CUSTOM", kind: "BALANCE" })).toEqual({
      kind: "BALANCE", amount: "50", dated: "true", dueMonth: "2027-01",
    });
    expect(targetFields({ ...base, cadence: "CUSTOM", kind: "BALANCE", dueDate: "" })).toEqual({
      kind: "BALANCE", amount: "50", dated: "false", dueMonth: undefined,
    });
  });

  it("sends a custom target's due date, and its repeat only when it repeats", () => {
    expect(targetFields({ ...base, cadence: "CUSTOM", repeat: true, repeatEvery: "6", repeatUnit: "MONTHS" })).toMatchObject({
      cadence: "CUSTOM", dueDate: "2027-01-02", repeatEvery: "6", repeatUnit: "MONTHS", dueDay: undefined,
    });
    expect(targetFields({ ...base, cadence: "CUSTOM", repeat: false, repeatEvery: "6" })).toMatchObject({
      cadence: "CUSTOM", repeatEvery: undefined, repeatUnit: undefined,
    });
  });

  it("round-trips through parseTargetInput back to the same target", () => {
    const targets = [
      target({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: 25000, weekday: 6 }),
      target({ kind: "REFILL", cadence: "MONTHLY", amount: 600000, dueDay: 15 }),
      target({ kind: "SET_ASIDE", cadence: "YEARLY", amount: 1200000, dueDate: utc(2027, 3, 15) }),
      target({ kind: "BALANCE", amount: 3000000, dueDate: utc(2027, 6) }),
      target({ kind: "BALANCE", amount: 10000000 }),
      target({ kind: "SET_ASIDE", cadence: "CUSTOM", amount: 300000, dueDate: utc(2027, 3, 15), repeatMonths: 6 }),
      target({ kind: "REFILL", cadence: "CUSTOM", amount: 300000, dueDate: utc(2027, 3, 15), repeatMonths: 24 }),
      target({ kind: "REFILL", cadence: "CUSTOM", amount: 300000, dueDate: utc(2027, 3, 15), repeatMonths: null }),
    ];
    for (const t of targets) expect(parseTargetInput(targetFields(draftFrom(t)))).toEqual(t);
  });
});

describe("a Payment Category's card targets (ADR 0043)", () => {
  it("offers only Pay specific amount monthly and Pay off balance by date", () => {
    expect(paymentEditorKinds()).toEqual(["PAY_MONTHLY", "PAY_OFF"]);
  });

  it("starts a new target as Pay specific amount monthly", () => {
    expect(draftFrom(null, true)).toMatchObject({ kind: "PAY_MONTHLY", cadence: "MONTHLY" });
  });

  it("reads a monthly Set aside as Pay specific amount monthly, and Pay off with its month", () => {
    expect(draftFrom(target({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: 50_000 }), true)).toMatchObject({
      kind: "PAY_MONTHLY",
      amount: "50",
    });
    expect(draftFrom(target({ kind: "PAY_OFF", dueDate: utc(2027, 4) }), true)).toMatchObject({
      kind: "PAY_OFF",
      amount: "",
      dueMonth: "2027-04",
    });
  });

  it("sends Pay specific amount monthly as a monthly Set aside and Pay off as a due month", () => {
    const monthly = { ...draftFrom(null, true), amount: "50", dueDay: "10" };
    expect(parseTargetInput(targetFields(monthly))).toEqual(
      target({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: 50_000, dueDay: 10 }),
    );
    const payOff: TargetDraft = { ...draftFrom(null, true), kind: "PAY_OFF", dueMonth: "2027-04" };
    expect(targetFields(payOff)).toEqual({ kind: "PAY_OFF", dueMonth: "2027-04" });
    expect(parseTargetInput(targetFields(payOff))).toEqual(target({ kind: "PAY_OFF", dueDate: utc(2027, 4) }));
  });
});
