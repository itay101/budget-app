import { deleteSummary, planCategoryMerge, replacementOptionsFor } from "./categoryMerge";

const may = new Date(Date.UTC(2026, 4, 1));
const june = new Date(Date.UTC(2026, 5, 1));
const july = new Date(Date.UTC(2026, 6, 1));

/** Each month's total assigned across both categories, before or after. */
function totalsByMonth(...rows: { month: Date; budgeted: number }[][]) {
  const totals = new Map<number, number>();
  for (const row of rows.flat()) totals.set(row.month.getTime(), (totals.get(row.month.getTime()) ?? 0) + row.budgeted);
  return totals;
}

describe("planCategoryMerge (ADR 0012)", () => {
  it("moves a month the replacement has no row for", () => {
    const plan = planCategoryMerge([{ id: "d-may", month: may, budgeted: 50_000 }], []);
    expect(plan).toEqual({ moves: [{ id: "d-may", month: may }], sums: [] });
  });

  it("adds a same-month assignment onto the replacement's row and drops the deleted one", () => {
    const plan = planCategoryMerge(
      [{ id: "d-may", month: may, budgeted: 50_000 }],
      [{ id: "r-may", month: may, budgeted: 30_000 }],
    );
    expect(plan).toEqual({
      moves: [],
      sums: [{ replacementRowId: "r-may", droppedRowId: "d-may", month: may, before: 30_000, after: 80_000 }],
    });
  });

  it("handles negative assignments and a mix of moves and sums", () => {
    const deleted = [
      { id: "d-may", month: may, budgeted: -10_000 },
      { id: "d-june", month: june, budgeted: 20_000 },
    ];
    const replacement = [
      { id: "r-may", month: may, budgeted: 25_000 },
      { id: "r-july", month: july, budgeted: 5_000 },
    ];
    const plan = planCategoryMerge(deleted, replacement);
    expect(plan.moves).toEqual([{ id: "d-june", month: june }]);
    expect(plan.sums).toEqual([
      { replacementRowId: "r-may", droppedRowId: "d-may", month: may, before: 25_000, after: 15_000 },
    ]);
  });

  it("leaves every month's total assigned unchanged", () => {
    const deleted = [
      { id: "d-may", month: may, budgeted: 50_000 },
      { id: "d-june", month: june, budgeted: 12_345 },
    ];
    const replacement = [
      { id: "r-may", month: may, budgeted: 30_000 },
      { id: "r-july", month: july, budgeted: 1_000 },
    ];
    const plan = planCategoryMerge(deleted, replacement);
    const after = [
      ...replacement.map((row) => {
        const sum = plan.sums.find((s) => s.replacementRowId === row.id);
        return { month: row.month, budgeted: sum ? sum.after : row.budgeted };
      }),
      ...plan.moves.map((move) => deleted.find((row) => row.id === move.id)!),
    ];
    expect(totalsByMonth(after)).toEqual(totalsByMonth(deleted, replacement));
  });

  it("is empty when the deleted category has no assignments", () => {
    expect(planCategoryMerge([], [{ id: "r-may", month: may, budgeted: 1 }])).toEqual({ moves: [], sums: [] });
    expect(planCategoryMerge([], [])).toEqual({ moves: [], sums: [] });
  });
});

describe("deleteSummary", () => {
  it("sums every assignment and counts the non-zero months", () => {
    expect(deleteSummary([{ budgeted: 50_000 }, { budgeted: 0 }, { budgeted: 70_000 }])).toEqual({
      assignedTotal: 120_000,
      monthCount: 2,
    });
  });

  it("is zero with no assignments", () => {
    expect(deleteSummary([])).toEqual({ assignedTotal: 0, monthCount: 0 });
  });
});

describe("replacementOptionsFor", () => {
  const groups = [
    { id: "g-bills", name: "Bills", categories: [{ id: "rent", name: "Rent", available: 1 }, { id: "old", name: "Old", available: 0 }] },
    { id: "g-fun", name: "Fun", categories: [{ id: "games", name: "Games", available: 0 }] },
  ];

  it("lists visible categories in their groups and hidden ones under Hidden", () => {
    expect(replacementOptionsFor(groups, new Set(["old"]))).toEqual([
      { id: "g-bills", name: "Bills", categories: [{ id: "rent", name: "Rent" }] },
      { id: "g-fun", name: "Fun", categories: [{ id: "games", name: "Games" }] },
      { id: "hidden", name: "Hidden", categories: [{ id: "old", name: "Old" }] },
    ]);
  });

  it("drops a group whose categories are all hidden, and the Hidden group when none are", () => {
    expect(replacementOptionsFor(groups, new Set(["games"])).map((g) => g.name)).toEqual(["Bills", "Hidden"]);
    expect(replacementOptionsFor(groups, new Set()).map((g) => g.name)).toEqual(["Bills", "Fun"]);
  });
});
