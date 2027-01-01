import {
  assertTargetFitsCategory,
  effectiveTarget,
  matchesQuickFilter,
  needFor,
  parseTargetInput,
  planTotals,
  targetStatus,
  type Target,
  type TargetRow,
  nextDue,
  overfundedBy,
} from "./targets";

// ADR 0011. Amounts in milliunits; months are UTC firsts.
const utc = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m - 1, d));
const $ = (dollars: number) => Math.round(dollars * 1000);

function target(partial: Partial<Target> & Pick<Target, "kind">): Target {
  return { cadence: null, amount: 0, weekday: null, dueDay: null, dueDate: null, ...partial };
}

const monthlySetAside = target({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: $(400) });
const monthlyRefill = target({ kind: "REFILL", cadence: "MONTHLY", amount: $(400) });

describe("effectiveTarget", () => {
  const rows: TargetRow[] = [
    { ...monthlySetAside, startMonth: utc(2026, 1) },
    { ...monthlyRefill, startMonth: utc(2026, 5) },
    { ...target({ kind: "NONE" }), startMonth: utc(2026, 9) },
  ];

  it("is the latest row starting on or before the month", () => {
    expect(effectiveTarget(rows, utc(2026, 3))?.kind).toBe("SET_ASIDE");
    expect(effectiveTarget(rows, utc(2026, 5))?.kind).toBe("REFILL");
    expect(effectiveTarget(rows, utc(2026, 8))?.kind).toBe("REFILL");
  });

  it("is null before the first row, and from a NONE row on", () => {
    expect(effectiveTarget(rows, utc(2025, 12))).toBeNull();
    expect(effectiveTarget(rows, utc(2026, 9))).toBeNull();
    expect(effectiveTarget(rows, utc(2027, 1))).toBeNull();
  });

  it("doesn't depend on the rows' order", () => {
    expect(effectiveTarget([...rows].reverse(), utc(2026, 6))?.kind).toBe("REFILL");
  });

  it("is null for a row missing what its cadence needs, rather than guessing", () => {
    const at = (t: Target) => effectiveTarget([{ ...t, startMonth: utc(2026, 1) }], utc(2026, 3));
    expect(at(target({ kind: "SET_ASIDE", cadence: "YEARLY", amount: $(1200) }))).toBeNull();
    expect(at(target({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: $(100) }))).toBeNull();
    expect(at(target({ kind: "REFILL", amount: $(100) }))).toBeNull();
    expect(at(target({ kind: "BALANCE", amount: $(100) }))?.kind).toBe("BALANCE");
  });
});

describe("needFor", () => {
  const oct = utc(2026, 10);

  describe("monthly set aside", () => {
    it("asks for the amount and ignores what was carried in", () => {
      expect(needFor(monthlySetAside, { carriedIn: $(1000), assigned: $(100) }, oct)).toMatchObject({
        ask: $(400),
        needed: $(300),
      });
    });

    it("needs nothing once assigned covers it, with a floor of 0", () => {
      expect(needFor(monthlySetAside, { carriedIn: 0, assigned: $(500) }, oct).needed).toBe(0);
    });
  });

  describe("monthly refill up to", () => {
    it("counts what was carried in toward the amount", () => {
      expect(needFor(monthlyRefill, { carriedIn: $(150), assigned: $(100) }, oct)).toMatchObject({
        ask: $(250),
        needed: $(150),
      });
    });

    it("asks for nothing when the carry-in already reaches the amount", () => {
      expect(needFor(monthlyRefill, { carriedIn: $(500), assigned: 0 }, oct)).toMatchObject({
        ask: 0,
        needed: 0,
      });
    });

    it("asks for the full amount in a future month, whatever is carried in (ADR 0048)", () => {
      expect(needFor(monthlyRefill, { carriedIn: $(500), assigned: $(100), future: true }, oct)).toMatchObject({
        ask: $(400),
        needed: $(300),
      });
    });

    it("leaves a Set aside unchanged in a future month", () => {
      expect(needFor(monthlySetAside, { carriedIn: $(500), assigned: 0, future: true }, oct).ask).toBe($(400));
    });
  });

  describe("weekly", () => {
    // October 2026 has five Fridays (2, 9, 16, 23, 30) and four Mondays.
    it("multiplies the amount by the number of that weekday in the month", () => {
      const fridays = target({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: $(100), weekday: 5 });
      const mondays = target({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: $(100), weekday: 1 });
      expect(needFor(fridays, { carriedIn: 0, assigned: 0 }, oct).ask).toBe($(500));
      expect(needFor(mondays, { carriedIn: 0, assigned: 0 }, oct).ask).toBe($(400));
    });

    it("counts the weekday in a 28-day, a leap and a 30-day month", () => {
      const weekly = (weekday: number) =>
        target({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: $(100), weekday });
      const ask = (weekday: number, month: Date) => needFor(weekly(weekday), { carriedIn: 0, assigned: 0 }, month).ask;
      // Feb 2026 starts on a Sunday: four of every weekday.
      for (let day = 0; day < 7; day++) expect(ask(day, utc(2026, 2))).toBe($(400));
      // Feb 2028 starts on a Tuesday and has 29 days: five Tuesdays.
      expect(ask(2, utc(2028, 2))).toBe($(500));
      expect(ask(3, utc(2028, 2))).toBe($(400));
      // Sep 2026 starts on a Tuesday and has 30 days: five Tuesdays and Wednesdays.
      expect(ask(2, utc(2026, 9))).toBe($(500));
      expect(ask(3, utc(2026, 9))).toBe($(500));
      expect(ask(4, utc(2026, 9))).toBe($(400));
    });

    it("applies the refill rule to the weekly total", () => {
      const refill = target({ kind: "REFILL", cadence: "WEEKLY", amount: $(100), weekday: 5 });
      expect(needFor(refill, { carriedIn: $(120), assigned: $(80) }, oct).needed).toBe($(300));
    });
  });

  describe("yearly refill up to", () => {
    const yearly = target({ kind: "REFILL", cadence: "YEARLY", amount: $(3600), dueDate: utc(2027, 3, 1) });

    it("spreads what's still to fund over the months left to the due month, counting this one", () => {
      // Oct..Mar = 6 months; $3,600 - $1,800 carried in = $1,800 -> $300 a month.
      expect(needFor(yearly, { carriedIn: $(1800), assigned: $(100) }, oct)).toMatchObject({
        ask: $(300),
        needed: $(200),
        goal: { have: $(1900), amount: $(3600) },
      });
    });

    it("asks for the whole remainder in the due month", () => {
      expect(needFor(yearly, { carriedIn: $(3000), assigned: 0 }, utc(2027, 3)).ask).toBe($(600));
    });

    it("counts nothing carried in toward the amount in a future month (ADR 0048)", () => {
      // Oct..Mar = 6 months; the whole $3,600 -> $600 a month.
      expect(needFor(yearly, { carriedIn: $(1800), assigned: 0, future: true }, oct)).toMatchObject({
        ask: $(600),
        goal: { have: 0, amount: $(3600) },
      });
    });

    it("starts the next cycle the month after the due date", () => {
      // April 2027: next due is March 2028, 12 months away including April.
      expect(needFor(yearly, { carriedIn: 0, assigned: 0 }, utc(2027, 4)).ask).toBe($(300));
    });

    it("repeats the due date every year even when it was stored for an earlier year", () => {
      const old = target({ kind: "REFILL", cadence: "YEARLY", amount: $(1200), dueDate: utc(2024, 12, 15) });
      // Oct..Dec 2026 = 3 months.
      expect(needFor(old, { carriedIn: 0, assigned: 0 }, oct).ask).toBe($(400));
    });

    it("rounds the monthly split up to the cent", () => {
      const odd = target({ kind: "REFILL", cadence: "YEARLY", amount: $(100), dueDate: utc(2026, 12, 1) });
      // $100 / 3 = $33.333... -> $33.34
      expect(needFor(odd, { carriedIn: 0, assigned: 0 }, oct).ask).toBe($(33.34));
    });
  });

  describe("yearly set aside", () => {
    // Cycle Apr 2026 - Mar 2027 (due Mar 1, 2027).
    const yearly = target({ kind: "SET_ASIDE", cadence: "YEARLY", amount: $(3600), dueDate: utc(2027, 3, 1) });
    const sixMonthsOf300 = new Map(
      ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].map((k) => [k, $(300)]),
    );

    it("counts what was assigned earlier this cycle, not the balance", () => {
      // $1,800 set aside Apr..Sep; $1,300 of it already spent (carried in $500).
      expect(
        needFor(yearly, { carriedIn: $(500), assigned: $(100), assignedByMonth: sixMonthsOf300 }, oct),
      ).toMatchObject({ ask: $(300), needed: $(200), goal: { have: $(1900), amount: $(3600) } });
    });

    it("doesn't count last cycle's assignments or leftover toward the new cycle", () => {
      const lastCycle = new Map([...sixMonthsOf300, ["2026-10", $(1800)]]);
      // April 2027 starts a new cycle: $3,600 over 12 months, despite $1,000 carried in.
      expect(
        needFor(yearly, { carriedIn: $(1000), assigned: 0, assignedByMonth: lastCycle }, utc(2027, 4)).ask,
      ).toBe($(300));
    });

    it("ignores this month's own assignment in the ask", () => {
      const withOct = new Map([...sixMonthsOf300, ["2026-10", $(100)]]);
      expect(
        needFor(yearly, { carriedIn: 0, assigned: $(100), assignedByMonth: withOct }, oct).ask,
      ).toBe($(300));
    });

    it("asks the full split when nothing was assigned this cycle", () => {
      expect(needFor(yearly, { carriedIn: $(5000), assigned: 0 }, oct).ask).toBe($(600));
    });
  });

  describe("have a balance of", () => {
    it("spreads a dated balance over the months left to its due month", () => {
      const dated = target({ kind: "BALANCE", amount: $(12000), dueDate: utc(2027, 6, 1) });
      // Oct..Jun = 9 months; ($12,000 - $5,000) / 9 = $777.777... -> $777.78
      expect(needFor(dated, { carriedIn: $(5000), assigned: 0 }, oct)).toMatchObject({
        ask: $(777.78),
        needed: $(777.78),
        goal: { have: $(5000), amount: $(12000) },
      });
    });

    it("asks for the whole remainder once the due month has passed", () => {
      const pastDue = target({ kind: "BALANCE", amount: $(1000), dueDate: utc(2026, 6, 1) });
      expect(needFor(pastDue, { carriedIn: $(400), assigned: $(100) }, oct)).toMatchObject({
        ask: $(600),
        needed: $(500),
      });
    });

    it("asks an undated balance for whatever is missing", () => {
      const undated = target({ kind: "BALANCE", amount: $(20000) });
      expect(needFor(undated, { carriedIn: $(19000), assigned: $(500) }, oct)).toMatchObject({
        ask: $(1000),
        needed: $(500),
      });
    });
  });

  it("needs nothing while snoozed, but keeps the ask (it still counts toward Cost to Be Me)", () => {
    expect(needFor(monthlySetAside, { carriedIn: 0, assigned: 0, snoozed: true }, oct)).toMatchObject({
      ask: $(400),
      needed: 0,
    });
  });
});

describe("targetStatus", () => {
  const oct = utc(2026, 10);
  const status = (t: Target | null, f: { carriedIn: number; assigned: number; available: number; snoozed?: boolean }) =>
    targetStatus(t, t ? needFor(t, f, oct) : null, f);

  it("is overspent whenever Available is negative, target or not", () => {
    expect(status(monthlySetAside, { carriedIn: 0, assigned: $(400), available: $(-50) })).toBe("overspent");
    expect(status(null, { carriedIn: 0, assigned: 0, available: $(-1) })).toBe("overspent");
  });

  it("shows credit overspending in amber and lets cash win when both happen", () => {
    expect(
      targetStatus(null, null, { carriedIn: 0, assigned: 0, available: $(-60), cashOverspending: 0, creditOverspending: $(60) }),
    ).toBe("credit_overspent");
    expect(
      targetStatus(null, null, { carriedIn: 0, assigned: 0, available: $(-100), cashOverspending: $(40), creditOverspending: $(60) }),
    ).toBe("overspent");
  });

  it("is none without a target", () => {
    expect(status(null, { carriedIn: 0, assigned: 0, available: $(10) })).toBe("none");
  });

  it("is snoozed while snoozed", () => {
    expect(status(monthlySetAside, { carriedIn: 0, assigned: 0, available: 0, snoozed: true })).toBe("snoozed");
  });

  it("is underfunded while money is still needed", () => {
    expect(status(monthlySetAside, { carriedIn: 0, assigned: $(100), available: $(100) })).toBe("underfunded");
  });

  it("is funded when exactly covered", () => {
    expect(status(monthlySetAside, { carriedIn: 0, assigned: $(400), available: $(400) })).toBe("funded");
  });

  it("is overfunded when more is assigned than this month asks", () => {
    expect(status(monthlySetAside, { carriedIn: 0, assigned: $(450), available: $(450) })).toBe("overfunded");
  });

  it("is overfunded when a balance target is already past its goal", () => {
    const undated = target({ kind: "BALANCE", amount: $(1000) });
    expect(status(undated, { carriedIn: $(1200), assigned: 0, available: $(1200) })).toBe("overfunded");
  });

  it("is on track when this month is covered but the whole goal isn't reached yet", () => {
    const yearly = target({ kind: "REFILL", cadence: "YEARLY", amount: $(3600), dueDate: utc(2027, 3, 1) });
    expect(status(yearly, { carriedIn: $(1800), assigned: $(300), available: $(2100) })).toBe("on_track");
  });
});

describe("planTotals", () => {
  it("sums needed (hidden included), adds overspending into Underfunded, and leaves undated balances out of Cost to Be Me", () => {
    const oct = utc(2026, 10);
    const undated = target({ kind: "BALANCE", amount: $(1000) });
    const rows = [
      { target: monthlySetAside, funding: { carriedIn: 0, assigned: $(100) }, available: $(100), hidden: false },
      { target: monthlySetAside, funding: { carriedIn: 0, assigned: 0 }, available: 0, hidden: true },
      { target: monthlySetAside, funding: { carriedIn: 0, assigned: 0, snoozed: true }, available: 0, hidden: false },
      { target: undated, funding: { carriedIn: 0, assigned: 0 }, available: 0, hidden: false },
      { target: null, funding: { carriedIn: 0, assigned: 0 }, available: $(-75), hidden: false },
    ].map((r) => ({ ...r, need: r.target ? needFor(r.target, r.funding, oct) : null }));

    expect(planTotals(rows)).toEqual({
      needed: $(300) + $(400) + $(1000),
      overspending: $(75),
      underfunded: $(300) + $(400) + $(1000) + $(75),
      costToBeMe: $(400) * 3,
    });
  });

  it("counts only cash overspending when a row says how much of its negative Available is cash", () => {
    expect(
      planTotals([
        { target: null, need: null, available: -100_000, overspending: 40_000 },
        { target: null, need: null, available: -60_000, overspending: 0 },
      ]),
    ).toMatchObject({ overspending: 40_000, underfunded: 40_000 });
  });
});

describe("matchesQuickFilter", () => {
  const row = (over: Partial<Parameters<typeof matchesQuickFilter>[1]>) => ({
    hidden: false,
    available: 0,
    status: "none" as const,
    needed: 0,
    snoozed: false,
    ...over,
  });

  it("All shows visible categories only", () => {
    expect(matchesQuickFilter("all", row({}))).toBe(true);
    expect(matchesQuickFilter("all", row({ hidden: true }))).toBe(false);
  });

  it("the other filters include hidden categories", () => {
    expect(matchesQuickFilter("underfunded", row({ hidden: true, needed: 1 }))).toBe(true);
    expect(matchesQuickFilter("snoozed", row({ hidden: true, status: "snoozed", snoozed: true }))).toBe(true);
  });

  it("Snoozed keeps a snoozed category that is overspent", () => {
    expect(matchesQuickFilter("snoozed", row({ status: "overspent", snoozed: true }))).toBe(true);
    expect(matchesQuickFilter("snoozed", row({ status: "overspent" }))).toBe(false);
  });

  it("Underfunded is needed > 0, including an overspent category that is still short", () => {
    expect(matchesQuickFilter("underfunded", row({ status: "overspent", needed: 1 }))).toBe(true);
    expect(matchesQuickFilter("underfunded", row({ status: "funded" }))).toBe(false);
  });

  it("Overfunded and Money Available follow status and Available", () => {
    expect(matchesQuickFilter("overfunded", row({ status: "overfunded" }))).toBe(true);
    expect(matchesQuickFilter("available", row({ available: 1 }))).toBe(true);
    expect(matchesQuickFilter("available", row({ available: 0 }))).toBe(false);
  });
});

describe("parseTargetInput", () => {
  const empty = { weekday: null, dueDay: null, dueDate: null };

  it("parses a monthly target, with or without a due day", () => {
    expect(parseTargetInput({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: "400" })).toEqual({
      kind: "SET_ASIDE",
      cadence: "MONTHLY",
      amount: $(400),
      ...empty,
    });
    expect(parseTargetInput({ kind: "REFILL", cadence: "MONTHLY", amount: "12.34", dueDay: "31" })).toEqual({
      kind: "REFILL",
      cadence: "MONTHLY",
      amount: $(12.34),
      ...empty,
      dueDay: 31,
    });
  });

  it("parses a weekly target with its weekday", () => {
    expect(parseTargetInput({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: "50", weekday: "0" })).toEqual({
      kind: "SET_ASIDE",
      cadence: "WEEKLY",
      amount: $(50),
      ...empty,
      weekday: 0,
    });
  });

  it("parses a yearly target's due date as UTC midnight", () => {
    expect(parseTargetInput({ kind: "REFILL", cadence: "YEARLY", amount: "1200", dueDate: "2027-03-15" })).toEqual({
      kind: "REFILL",
      cadence: "YEARLY",
      amount: $(1200),
      ...empty,
      dueDate: utc(2027, 3, 15),
    });
  });

  it("parses an undated balance, and a dated one's due month as its UTC first", () => {
    expect(parseTargetInput({ kind: "BALANCE", amount: "5000" })).toEqual({
      kind: "BALANCE",
      cadence: null,
      amount: $(5000),
      ...empty,
    });
    expect(parseTargetInput({ kind: "BALANCE", amount: "5000", dated: "true", dueMonth: "2027-06" })).toEqual({
      kind: "BALANCE",
      cadence: null,
      amount: $(5000),
      ...empty,
      dueDate: utc(2027, 6),
    });
  });

  it("treats a checkbox's default \"on\" as a dated balance", () => {
    expect(parseTargetInput({ kind: "BALANCE", amount: "1", dated: "on", dueMonth: "2027-06" }).dueDate).toEqual(
      utc(2027, 6),
    );
  });

  it("drops fields the kind and cadence don't use", () => {
    const stray = { weekday: "3", dueDay: "10", dueDate: "2027-01-01", dated: "true", dueMonth: "2027-01" };
    expect(parseTargetInput({ kind: "SET_ASIDE", cadence: "MONTHLY", amount: "1", ...stray })).toMatchObject({
      weekday: null,
      dueDate: null,
    });
    expect(parseTargetInput({ kind: "SET_ASIDE", cadence: "WEEKLY", amount: "1", ...stray })).toMatchObject({
      dueDay: null,
      dueDate: null,
    });
    expect(parseTargetInput({ kind: "BALANCE", cadence: "YEARLY", amount: "1", ...stray })).toMatchObject({
      cadence: null,
      weekday: null,
      dueDay: null,
      dueDate: utc(2027, 1),
    });
  });

  it.each([
    ["no kind", { cadence: "MONTHLY", amount: "1" }, "Choose a target type"],
    ["NONE as a kind", { kind: "NONE", amount: "1" }, "Choose a target type"],
    ["a zero amount", { kind: "BALANCE", amount: "0" }, "greater than zero"],
    ["a negative amount", { kind: "BALANCE", amount: "-5" }, "greater than zero"],
    ["a non-numeric amount", { kind: "BALANCE", amount: "abc" }, "Enter a target amount"],
    ["an amount past a Postgres Int", { kind: "BALANCE", amount: "3000000" }, "too large"],
    ["Set aside with no cadence", { kind: "SET_ASIDE", amount: "1" }, "how often"],
    ["an unknown cadence", { kind: "REFILL", cadence: "DAILY", amount: "1" }, "how often"],
    ["weekly with no weekday", { kind: "SET_ASIDE", cadence: "WEEKLY", amount: "1" }, "day of the week"],
    ["weekday 7", { kind: "SET_ASIDE", cadence: "WEEKLY", amount: "1", weekday: "7" }, "day of the week"],
    ["weekday -1", { kind: "SET_ASIDE", cadence: "WEEKLY", amount: "1", weekday: "-1" }, "day of the week"],
    ["weekday 1.5", { kind: "SET_ASIDE", cadence: "WEEKLY", amount: "1", weekday: "1.5" }, "day of the week"],
    ["due day 0", { kind: "SET_ASIDE", cadence: "MONTHLY", amount: "1", dueDay: "0" }, "between 1 and 31"],
    ["due day 32", { kind: "SET_ASIDE", cadence: "MONTHLY", amount: "1", dueDay: "32" }, "between 1 and 31"],
    ["yearly with no due date", { kind: "REFILL", cadence: "YEARLY", amount: "1" }, "due date"],
    ["a yearly due date that isn't a date", { kind: "REFILL", cadence: "YEARLY", amount: "1", dueDate: "2027-02-30" }, "due date"],
    ["a dated balance with no due month", { kind: "BALANCE", amount: "1", dated: "true" }, "due month"],
    ["a dated balance with a bad due month", { kind: "BALANCE", amount: "1", dated: "true", dueMonth: "2027-13" }, "due month"],
    ["custom with no due date", { kind: "SET_ASIDE", cadence: "CUSTOM", amount: "1" }, "custom target needs a due date"],
    ["custom every 0 months", { kind: "SET_ASIDE", cadence: "CUSTOM", amount: "1", dueDate: "2027-03-15", repeatEvery: "0", repeatUnit: "MONTHS" }, "1 to 12"],
    ["custom every 13 months", { kind: "SET_ASIDE", cadence: "CUSTOM", amount: "1", dueDate: "2027-03-15", repeatEvery: "13", repeatUnit: "MONTHS" }, "1 to 12"],
    ["custom repeat with no unit", { kind: "SET_ASIDE", cadence: "CUSTOM", amount: "1", dueDate: "2027-03-15", repeatEvery: "2" }, "months or years"],
  ])("rejects %s", (_, input, message) => {
    expect(() => parseTargetInput(input)).toThrow(message);
  });
});

describe("custom targets (ADR 0049)", () => {
  const oct = utc(2026, 10);
  // Due Mar 15, 2027, set up in October 2026.
  const custom = (partial: Partial<Target>): Target =>
    target({ kind: "SET_ASIDE", cadence: "CUSTOM", amount: $(300), dueDate: utc(2027, 3, 15), startMonth: oct, ...partial });
  const assigned = (entries: [string, number][]) => new Map(entries);

  describe("set aside, every 6 months", () => {
    const everySix = custom({ repeatMonths: 6 });

    it("spreads the amount over the months to the first due date, like YNAB's $300 every six months", () => {
      expect(needFor(everySix, { carriedIn: 0, assigned: 0 }, oct)).toMatchObject({
        ask: $(50),
        needed: $(50),
        goal: { have: 0, amount: $(300) },
      });
    });

    it("counts what was set aside earlier this period, not the balance", () => {
      const byMonth = assigned([["2026-10", $(50)], ["2026-11", $(50)]]);
      // $200 left over Dec..Mar (4 months), even though $80 was spent.
      expect(needFor(everySix, { carriedIn: $(20), assigned: $(50), assignedByMonth: byMonth }, utc(2026, 12))).toMatchObject({
        ask: $(50),
        needed: 0,
        goal: { have: $(150), amount: $(300) },
      });
    });

    it("starts the next period the month after the due month, without last period's money", () => {
      const byMonth = assigned(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"].map((k) => [k, $(50)]));
      // April 2027: next due September 2027, six months counting April.
      expect(needFor(everySix, { carriedIn: $(300), assigned: 0, assignedByMonth: byMonth }, utc(2027, 4)).ask).toBe($(50));
      expect(nextDue(everySix, utc(2027, 4))).toBe("2027-09-15");
    });

    it("spreads a first due date further than one period over every month from the start", () => {
      const farAway = custom({ repeatMonths: 6, dueDate: utc(2028, 3, 15), amount: $(1800) });
      // Oct 2026..Mar 2028 is 18 months.
      expect(needFor(farAway, { carriedIn: 0, assigned: 0 }, oct).ask).toBe($(100));
      const byMonth = assigned([["2026-10", $(100)]]);
      expect(needFor(farAway, { carriedIn: 0, assigned: 0, assignedByMonth: byMonth }, utc(2026, 11)).goal).toEqual({
        have: $(100),
        amount: $(1800),
      });
    });
  });

  it("repeats every 2 years when it's 24 months", () => {
    const everyTwoYears = custom({ repeatMonths: 24, amount: $(2400) });
    expect(needFor(everyTwoYears, { carriedIn: 0, assigned: 0 }, utc(2027, 4)).ask).toBe($(100));
    expect(nextDue(everyTwoYears, utc(2027, 4))).toBe("2029-03-15");
  });

  it("refills up to the amount from what's carried in, or the whole amount in a future month", () => {
    const everyTwo = custom({ kind: "REFILL", repeatMonths: 2, amount: $(200), dueDate: utc(2026, 11, 10) });
    // Oct..Nov = 2 months; $200 - $50 carried in = $150.
    expect(needFor(everyTwo, { carriedIn: $(50), assigned: 0 }, oct).ask).toBe($(75));
    expect(needFor(everyTwo, { carriedIn: $(50), assigned: 0, future: true }, oct).ask).toBe($(100));
  });

  it("clamps a due day past the month's end", () => {
    expect(nextDue(custom({ repeatMonths: 1, dueDate: utc(2027, 1, 31) }), utc(2027, 2))).toBe("2027-02-28");
  });

  describe("one-time (no repeat)", () => {
    const once = custom({ repeatMonths: null });

    it("sets aside by the due date, counting what was assigned since it started", () => {
      const byMonth = assigned([["2026-10", $(100)]]);
      expect(needFor(once, { carriedIn: 0, assigned: 0, assignedByMonth: byMonth }, utc(2026, 11)).ask).toBe($(40));
    });

    it("fills up to the amount from the balance", () => {
      expect(needFor(custom({ kind: "REFILL", repeatMonths: null }), { carriedIn: $(120), assigned: 0 }, oct).ask).toBe($(30));
    });

    it("is no longer in effect after its due month", () => {
      const rows: TargetRow[] = [{ ...once, startMonth: oct }];
      expect(effectiveTarget(rows, utc(2027, 3))).not.toBeNull();
      expect(effectiveTarget(rows, utc(2027, 4))).toBeNull();
    });
  });

  it("parses every N months or years into months, and no repeat as null", () => {
    const base = { kind: "SET_ASIDE", cadence: "CUSTOM", amount: "300", dueDate: "2027-03-15" };
    expect(parseTargetInput({ ...base, repeatEvery: "6", repeatUnit: "MONTHS" }).repeatMonths).toBe(6);
    expect(parseTargetInput({ ...base, repeatEvery: "2", repeatUnit: "YEARS" }).repeatMonths).toBe(24);
    expect(parseTargetInput(base)).toEqual({
      kind: "SET_ASIDE",
      cadence: "CUSTOM",
      amount: $(300),
      weekday: null,
      dueDay: null,
      dueDate: utc(2027, 3, 15),
      repeatMonths: null,
    });
  });

  it("is overfunded by what's assigned over this month's ask, like a yearly target", () => {
    const everySix = custom({ kind: "REFILL", repeatMonths: 6 });
    expect(overfundedBy(everySix, { ask: $(50), needed: 0 }, { carriedIn: $(500), assigned: $(80) }, oct)).toBe($(30));
  });
});

describe("nextDue", () => {
  const november = new Date(Date.UTC(2026, 10, 1));
  const base = { amount: 10_000, weekday: null, dueDay: null, dueDate: null } as const;

  it("is null without a target, for NONE, a monthly target with no due day, or an undated balance", () => {
    expect(nextDue(null, november)).toBeNull();
    expect(nextDue({ ...base, kind: "NONE", cadence: null }, november)).toBeNull();
    expect(nextDue({ ...base, kind: "SET_ASIDE", cadence: "MONTHLY" }, november)).toBeNull();
    expect(nextDue({ ...base, kind: "BALANCE", cadence: null }, november)).toBeNull();
  });

  it("uses a monthly due day, clamped to the month's last day", () => {
    expect(nextDue({ ...base, kind: "SET_ASIDE", cadence: "MONTHLY", dueDay: 15 }, november)).toBe("2026-11-15");
    expect(nextDue({ ...base, kind: "REFILL", cadence: "MONTHLY", dueDay: 31 }, november)).toBe("2026-11-30");
  });

  it("uses a weekly target's first matching weekday in the month", () => {
    // 1 Nov 2026 is a Sunday; Wednesday is the 4th.
    expect(nextDue({ ...base, kind: "SET_ASIDE", cadence: "WEEKLY", weekday: 3 }, november)).toBe("2026-11-04");
  });

  it("uses a yearly target's next occurrence on or after the month", () => {
    const yearly = { ...base, kind: "SET_ASIDE" as const, cadence: "YEARLY" as const };
    expect(nextDue({ ...yearly, dueDate: new Date(Date.UTC(2025, 2, 20)) }, november)).toBe("2027-03-20");
    expect(nextDue({ ...yearly, dueDate: new Date(Date.UTC(2025, 11, 5)) }, november)).toBe("2026-12-05");
  });

  it("clamps a yearly 29 February to the 28th in a non-leap year", () => {
    const leapDay = {
      ...base,
      kind: "SET_ASIDE" as const,
      cadence: "YEARLY" as const,
      dueDate: new Date(Date.UTC(2024, 1, 29)),
    };
    expect(nextDue(leapDay, november)).toBe("2027-02-28");
    expect(nextDue(leapDay, new Date(Date.UTC(2027, 10, 1)))).toBe("2028-02-29");
  });

  it("uses a dated balance's due date", () => {
    expect(
      nextDue({ ...base, kind: "BALANCE", cadence: null, dueDate: new Date(Date.UTC(2027, 5, 1)) }, november),
    ).toBe("2027-06-01");
  });
});

describe("overfundedBy", () => {
  const november = new Date(Date.UTC(2026, 10, 1));
  const base = { amount: 50_000, weekday: null, dueDay: null, dueDate: null } as const;
  const need = (ask: number) => ({ ask, needed: 0 });

  it("for Set aside, yearly and dated targets, is Assigned over this month's ask", () => {
    expect(overfundedBy({ ...base, kind: "SET_ASIDE", cadence: "MONTHLY" }, need(50_000), { carriedIn: 90_000, assigned: 70_000 }, november)).toBe(20_000);
    expect(overfundedBy({ ...base, kind: "BALANCE", cadence: null, dueDate: new Date(Date.UTC(2027, 0, 1)) }, need(10_000), { carriedIn: 0, assigned: 15_000 }, november)).toBe(5_000);
  });

  it("for a monthly Refill or an undated balance, is what's funded over the amount", () => {
    expect(overfundedBy({ ...base, kind: "REFILL", cadence: "MONTHLY" }, need(0), { carriedIn: 40_000, assigned: 30_000 }, november)).toBe(20_000);
    expect(overfundedBy({ ...base, kind: "BALANCE", cadence: null }, need(0), { carriedIn: 45_000, assigned: 10_000 }, november)).toBe(5_000);
  });

  it("for a Refill in a future month, counts only what's assigned (ADR 0048)", () => {
    const refill = { ...base, kind: "REFILL", cadence: "MONTHLY" } as const;
    expect(overfundedBy(refill, need(50_000), { carriedIn: 40_000, assigned: 60_000, future: true }, november)).toBe(10_000);
    expect(overfundedBy(refill, need(50_000), { carriedIn: 40_000, assigned: 30_000, future: true }, november)).toBe(0);
  });

  it("is 0 without a target or when nothing is over", () => {
    expect(overfundedBy(null, null, { carriedIn: 0, assigned: 99_000 }, november)).toBe(0);
    expect(overfundedBy({ ...base, kind: "SET_ASIDE", cadence: "MONTHLY" }, need(50_000), { carriedIn: 0, assigned: 40_000 }, november)).toBe(0);
  });
});

describe("a Payment Category with no target (ADR 0042)", () => {
  const need = { ask: 300_000, needed: 200_000, goal: { have: 100_000, amount: 300_000 } };

  it("is underfunded while Available is below what the card owes, and funded once it covers it", () => {
    expect(targetStatus(null, need, { carriedIn: 0, assigned: 0, available: 100_000 })).toBe("underfunded");
    expect(targetStatus(null, { ...need, needed: 0 }, { carriedIn: 0, assigned: 300_000, available: 300_000 })).toBe("funded");
  });

  it("still shows overspending first", () => {
    expect(targetStatus(null, need, { carriedIn: 0, assigned: 0, available: -10_000 })).toBe("overspent");
  });

  it("counts toward Needed but not Cost to Be Me", () => {
    expect(planTotals([{ target: null, need, available: 100_000 }])).toEqual({
      needed: 200_000,
      overspending: 0,
      underfunded: 200_000,
      costToBeMe: 0,
    });
  });
});

describe("Pay off balance by date (ADR 0043)", () => {
  const jan = new Date(Date.UTC(2027, 0, 1));
  const payOff: Target = {
    kind: "PAY_OFF",
    cadence: null,
    amount: 0,
    weekday: null,
    dueDay: null,
    dueDate: new Date(Date.UTC(2027, 3, 1)), // April: 4 months from January, counting both
  };

  it("spreads what the card owes over the months left to the due month", () => {
    const need = needFor(payOff, { carriedIn: 0, assigned: 0, card: { owed: 1_000_000, available: 0 } }, jan);
    expect(need).toEqual({ ask: 250_000, needed: 250_000, goal: { have: 0, amount: 1_000_000 } });
  });

  it("leaves out money already in the category and counts this month's assignment", () => {
    const need = needFor(payOff, { carriedIn: 200_000, assigned: 100_000, card: { owed: 1_000_000, available: 300_000 } }, jan);
    // 1,000 owed − 200 there before January = 800 over 4 months = 200; 100 assigned.
    expect(need).toMatchObject({ ask: 200_000, needed: 100_000 });
  });

  it("asks for the rest once the due month has passed", () => {
    const may = new Date(Date.UTC(2027, 4, 1));
    expect(needFor(payOff, { carriedIn: 0, assigned: 0, card: { owed: 90_000, available: 0 } }, may).ask).toBe(90_000);
  });

  it("asks nothing without a card balance", () => {
    expect(needFor(payOff, { carriedIn: 0, assigned: 0 }, jan).ask).toBe(0);
  });

  it("is on track once this month's share is assigned", () => {
    const funding = { carriedIn: 0, assigned: 250_000, card: { owed: 1_000_000, available: 250_000 } };
    const need = needFor(payOff, funding, jan);
    expect(targetStatus(payOff, need, { ...funding, available: 250_000 })).toBe("on_track");
  });

  it("parses from a due month alone", () => {
    expect(parseTargetInput({ kind: "PAY_OFF", dueMonth: "2027-04" })).toEqual(payOff);
    expect(() => parseTargetInput({ kind: "PAY_OFF" })).toThrow("Pay off balance by date needs a month");
  });

  it("is due in its month", () => {
    expect(nextDue(payOff, jan)).toBe("2027-04-01");
  });

  it("fits only a Payment Category, which takes only the two card targets", () => {
    const monthly: Target = { ...payOff, kind: "SET_ASIDE", cadence: "MONTHLY", amount: 50_000, dueDate: null };
    expect(() => assertTargetFitsCategory(payOff, true)).not.toThrow();
    expect(() => assertTargetFitsCategory(monthly, true)).not.toThrow();
    expect(() => assertTargetFitsCategory({ ...monthly, kind: "REFILL" }, true)).toThrow("This target type isn't available for this category");
    expect(() => assertTargetFitsCategory({ ...monthly, cadence: "WEEKLY", weekday: 1 }, true)).toThrow("This target type isn't available for this category");
    expect(() => assertTargetFitsCategory(payOff, false)).toThrow("This target type isn't available for this category");
    expect(() => assertTargetFitsCategory({ ...monthly, kind: "REFILL" }, false)).not.toThrow();
  });
});
