import { beforeIdForStep, dropBeforeId, dropEdge, reorderIds } from "@/lib/reorder";

describe("reorderIds", () => {
  const ids = ["a", "b", "c", "d"];

  it("moves an id up, before another", () => {
    expect(reorderIds(ids, "c", "a")).toEqual(["c", "a", "b", "d"]);
  });

  it("moves an id down, before another", () => {
    expect(reorderIds(ids, "a", "d")).toEqual(["b", "c", "a", "d"]);
  });

  it("moves an id to the end when there's nothing to go before", () => {
    expect(reorderIds(ids, "b", null)).toEqual(["a", "c", "d", "b"]);
  });

  it("puts it at the end when the id to go before isn't in the list", () => {
    expect(reorderIds(ids, "b", "z")).toEqual(["a", "c", "d", "b"]);
  });

  it("adds an id that wasn't in the list yet", () => {
    expect(reorderIds(ids, "x", "c")).toEqual(["a", "b", "x", "c", "d"]);
  });

  it("leaves the order alone when an id goes before the one already after it", () => {
    expect(reorderIds(ids, "b", "c")).toEqual(ids);
  });
});

describe("beforeIdForStep", () => {
  const ids = ["a", "b", "c", "d"];

  it("moves up by going before the one above", () => {
    expect(beforeIdForStep(ids, "c", -1)).toBe("b");
  });

  it("moves down by going before the one two below", () => {
    expect(beforeIdForStep(ids, "a", 1)).toBe("c");
  });

  it("moves the second to last down to the end", () => {
    expect(beforeIdForStep(ids, "c", 1)).toBeNull();
  });

  it("can't move the first up or the last down", () => {
    expect(beforeIdForStep(ids, "a", -1)).toBeUndefined();
    expect(beforeIdForStep(ids, "d", 1)).toBeUndefined();
  });

  it("can't move an id that isn't in the list", () => {
    expect(beforeIdForStep(ids, "z", 1)).toBeUndefined();
  });

  it("each step lands one place over", () => {
    expect(reorderIds(ids, "b", beforeIdForStep(ids, "b", 1)!)).toEqual(["a", "c", "b", "d"]);
    expect(reorderIds(ids, "b", beforeIdForStep(ids, "b", -1)!)).toEqual(["b", "a", "c", "d"]);
  });
});

describe("dropEdge", () => {
  const rect = { top: 100, height: 40 };

  it("is before over the top half and after over the bottom half", () => {
    expect(dropEdge(110, rect)).toBe("before");
    expect(dropEdge(130, rect)).toBe("after");
  });
});

describe("dropBeforeId", () => {
  it("goes before the target for its top half", () => {
    expect(dropBeforeId("before", "fun", "savings")).toBe("fun");
  });

  it("goes before the next row for its bottom half, or last", () => {
    expect(dropBeforeId("after", "fun", "savings")).toBe("savings");
    expect(dropBeforeId("after", "savings", null)).toBeNull();
  });
});
