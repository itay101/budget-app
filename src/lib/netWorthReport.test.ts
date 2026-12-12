import { buildNetWorthReport, type NetWorthAccountMeta } from "@/lib/netWorthReport";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const account = (id: string, extra: Partial<NetWorthAccountMeta> = {}): NetWorthAccountMeta => ({
  id,
  name: id,
  onBudget: true,
  closed: false,
  ...extra,
});

describe("buildNetWorthReport (#246)", () => {
  it("runs each account's balance from its opening balance through the months", () => {
    const report = buildNetWorthReport({
      months: ["2026-10", "2026-11", "2026-12"],
      accounts: [account("checking")],
      openingByAccount: new Map([["checking", 1_000_000]]),
      rows: [
        { accountId: "checking", date: day("2026-10-05"), amount: 500_000 },
        { accountId: "checking", date: day("2026-10-20"), amount: -200_000 },
        { accountId: "checking", date: day("2026-12-01"), amount: -100_000 },
      ],
    });
    expect(report.accounts[0].balances).toEqual([1_300_000, 1_300_000, 1_200_000]);
    expect(report.startingNetWorth).toBe(1_000_000);
    expect(report.change).toBe(200_000);
  });

  it("counts a balance above zero as an asset and below zero as a debt, month by month", () => {
    const report = buildNetWorthReport({
      months: ["2026-11", "2026-12"],
      accounts: [account("checking"), account("card", { onBudget: false })],
      openingByAccount: new Map([
        ["checking", 2_000_000],
        ["card", 100_000],
      ]),
      rows: [{ accountId: "card", date: day("2026-12-03"), amount: -400_000 }],
    });
    expect(report.assets).toEqual([2_100_000, 2_000_000]);
    expect(report.debts).toEqual([0, -300_000]);
    expect(report.netWorth).toEqual([2_100_000, 1_700_000]);
    expect(report.change).toBe(-400_000);
  });

  it("leaves out an account at zero all through the range and sorts the rest by last balance", () => {
    const report = buildNetWorthReport({
      months: ["2026-12"],
      accounts: [account("empty"), account("small"), account("big"), account("loan"), account("also-big")],
      openingByAccount: new Map([
        ["small", 10_000],
        ["big", 5_000_000],
        ["also-big", 5_000_000],
        ["loan", -1_000_000],
      ]),
      rows: [],
    });
    expect(report.accounts.map((a) => a.id)).toEqual(["also-big", "big", "small", "loan"]);
  });

  it("keeps an account emptied during the range, closed or not, since its money is in the change", () => {
    const report = buildNetWorthReport({
      months: ["2026-11", "2026-12"],
      accounts: [account("old", { closed: true })],
      openingByAccount: new Map([["old", 300_000]]),
      rows: [{ accountId: "old", date: day("2026-11-10"), amount: -300_000 }],
    });
    expect(report.accounts.map((a) => [a.id, a.balances])).toEqual([["old", [0, 0]]]);
    expect(report.change).toBe(-300_000);
  });

  it("skips rows outside the range or for an account it wasn't given", () => {
    const report = buildNetWorthReport({
      months: ["2026-12"],
      accounts: [account("checking")],
      openingByAccount: new Map(),
      rows: [
        { accountId: "checking", date: day("2027-01-01"), amount: 9_000 },
        { accountId: "elsewhere", date: day("2026-12-01"), amount: 9_000 },
        { accountId: "checking", date: day("2026-12-31"), amount: 1_000 },
      ],
    });
    expect(report.netWorth).toEqual([1_000]);
  });

  it("is all zeros with no months", () => {
    const report = buildNetWorthReport({ months: [], accounts: [account("a")], openingByAccount: new Map(), rows: [] });
    expect(report).toMatchObject({ assets: [], debts: [], netWorth: [], change: 0, accounts: [] });
  });
});
