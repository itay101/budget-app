import { MATCH_WINDOW_DAYS, matchImportRows, type MatchCandidate } from "@/lib/importMatch";

function candidate(id: string, date: string, amount: number, createdAt = "2026-01-01T00:00:00Z"): MatchCandidate {
  return { id, date, amount, createdAt: new Date(createdAt) };
}

describe("matchImportRows (#272 / ADR 0019)", () => {
  it("matches the same amount within the window", () => {
    expect(
      matchImportRows([{ date: "2026-12-10", amount: -45_000 }], [candidate("a", "2026-12-07", -45_000)]),
    ).toEqual(["a"]);
  });

  it("allows exactly MATCH_WINDOW_DAYS apart, in either direction, and no more", () => {
    expect(MATCH_WINDOW_DAYS).toBe(10);
    const rows = [
      { date: "2026-12-11", amount: -1_000 },
      { date: "2026-12-11", amount: -2_000 },
      { date: "2026-12-11", amount: -3_000 },
    ];
    expect(
      matchImportRows(rows, [
        candidate("before", "2026-12-01", -1_000),
        candidate("after", "2026-12-21", -2_000),
        candidate("tooFar", "2026-11-30", -3_000),
      ]),
    ).toEqual(["before", "after", null]);
  });

  it("never matches a different amount, including the opposite sign", () => {
    expect(
      matchImportRows(
        [{ date: "2026-12-10", amount: -45_000 }],
        [candidate("other", "2026-12-10", -45_001), candidate("inflow", "2026-12-10", 45_000)],
      ),
    ).toEqual([null]);
  });

  it("prefers the closest date, then the earlier date, then the earlier-created row", () => {
    const row = [{ date: "2026-12-10", amount: -5_000 }];
    expect(
      matchImportRows(row, [candidate("far", "2026-12-04", -5_000), candidate("near", "2026-12-12", -5_000)]),
    ).toEqual(["near"]);
    expect(
      matchImportRows(row, [candidate("later", "2026-12-12", -5_000), candidate("earlier", "2026-12-08", -5_000)]),
    ).toEqual(["earlier"]);
    expect(
      matchImportRows(row, [
        candidate("newer", "2026-12-10", -5_000, "2026-12-10T09:00:00Z"),
        candidate("older", "2026-12-10", -5_000, "2026-12-10T08:00:00Z"),
      ]),
    ).toEqual(["older"]);
  });

  it("uses each candidate once, in file order", () => {
    const rows = [
      { date: "2026-12-10", amount: -5_000 },
      { date: "2026-12-10", amount: -5_000 },
      { date: "2026-12-10", amount: -5_000 },
    ];
    expect(
      matchImportRows(rows, [candidate("a", "2026-12-10", -5_000), candidate("b", "2026-12-11", -5_000)]),
    ).toEqual(["a", "b", null]);
  });

  it("returns one null per row when there are no candidates", () => {
    expect(matchImportRows([{ date: "2026-12-10", amount: 1 }, { date: "2026-12-11", amount: 2 }], [])).toEqual([
      null,
      null,
    ]);
  });
});
