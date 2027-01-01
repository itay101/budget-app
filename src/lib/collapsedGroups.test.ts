import { readCollapsed, writeCollapsed } from "./collapsedGroups";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe("collapsed groups (#409, #410)", () => {
  it("reads nothing folded when the entry is missing, broken or the wrong shape", () => {
    expect(readCollapsed(memoryStorage(), "categoryGroups").size).toBe(0);
    expect(readCollapsed(memoryStorage({ "budget-app:collapsed:categoryGroups": "{oops" }), "categoryGroups").size).toBe(0);
    expect(readCollapsed(memoryStorage({ "budget-app:collapsed:categoryGroups": '{"a":1}' }), "categoryGroups").size).toBe(0);
    expect(readCollapsed(undefined, "categoryGroups").size).toBe(0);
  });

  it("folds and unfolds one group, keeping the others and each scope apart", () => {
    const storage = memoryStorage();
    writeCollapsed(storage, "categoryGroups", "bills", true);
    writeCollapsed(storage, "categoryGroups", "fun", true);
    writeCollapsed(storage, "accountGroups", "cash", true);
    expect([...writeCollapsed(storage, "categoryGroups", "bills", false)]).toEqual(["fun"]);
    expect([...readCollapsed(storage, "categoryGroups")]).toEqual(["fun"]);
    expect([...readCollapsed(storage, "accountGroups")]).toEqual(["cash"]);
  });

  it("keeps only string ids from a hand-edited entry", () => {
    const storage = memoryStorage({ "budget-app:collapsed:accountGroups": '["cash", 3, null, "credit"]' });
    expect([...readCollapsed(storage, "accountGroups")]).toEqual(["cash", "credit"]);
  });

  it("still folds when saving fails", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect([...writeCollapsed(storage, "categoryGroups", "bills", true)]).toEqual(["bills"]);
  });
});
