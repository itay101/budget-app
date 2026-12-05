import {
  flagFilterParam,
  hasActiveTransactionFilters,
  parseTransactionFilters,
  parseTransactionFiltersFromSearchParams,
  transactionFiltersWhere,
} from "./transactionFilters";

describe("parseTransactionFilters", () => {
  it("falls back to a null preset for an unrecognized value", () => {
    expect(parseTransactionFilters({ preset: "not-a-preset" }).preset).toBe(
      null,
    );
  });

  it("accepts every recognized preset", () => {
    for (const preset of ["mtd", "30d", "3m", "ytd", "1y"]) {
      expect(parseTransactionFilters({ preset }).preset).toBe(preset);
    }
  });

  it("falls back to 'all' for an unrecognized direction", () => {
    expect(parseTransactionFilters({ direction: "sideways" }).direction).toBe(
      "all",
    );
  });

  it("accepts inflow and outflow", () => {
    expect(parseTransactionFilters({ direction: "inflow" }).direction).toBe(
      "inflow",
    );
    expect(parseTransactionFilters({ direction: "outflow" }).direction).toBe(
      "outflow",
    );
  });

  it("defaults every field to its empty/unfiltered value on empty params", () => {
    expect(parseTransactionFilters({})).toEqual({
      dateFrom: "",
      dateTo: "",
      preset: null,
      category: "",
      direction: "all",
      q: "",
      flag: "",
    });
  });
});

describe("parseTransactionFiltersFromSearchParams", () => {
  it("keeps the first value for a duplicated query key, matching parseTransactionFilters/URLSearchParams.get", () => {
    const params = new URLSearchParams();
    params.append("direction", "inflow");
    params.append("direction", "outflow");

    expect(parseTransactionFiltersFromSearchParams(params).direction).toBe(
      "inflow",
    );
    expect(params.get("direction")).toBe("inflow");
  });

  it("agrees with parseTransactionFilters on a single-valued URL", () => {
    const params = new URLSearchParams({
      from: "2026-01-01",
      category: "cat-1",
      direction: "outflow",
      q: "coffee",
    });

    expect(parseTransactionFiltersFromSearchParams(params)).toEqual(
      parseTransactionFilters({
        from: "2026-01-01",
        category: "cat-1",
        direction: "outflow",
        q: "coffee",
      }),
    );
  });
});

describe("hasActiveTransactionFilters", () => {
  it("is false on empty params", () => {
    const filters = parseTransactionFilters({});
    expect(hasActiveTransactionFilters(filters)).toBe(false);
  });

  it("is true once any single filter is set", () => {
    expect(
      hasActiveTransactionFilters(parseTransactionFilters({ q: "coffee" })),
    ).toBe(true);
    expect(
      hasActiveTransactionFilters(
        parseTransactionFilters({ category: "cat-1" }),
      ),
    ).toBe(true);
    expect(
      hasActiveTransactionFilters(
        parseTransactionFilters({ direction: "inflow" }),
      ),
    ).toBe(true);
    expect(
      hasActiveTransactionFilters(
        parseTransactionFilters({ from: "2026-01-01" }),
      ),
    ).toBe(true);
  });
});

describe("flag filter (#245)", () => {
  it("parses flagged, unflagged and a color (case-insensitively), else all", () => {
    expect(parseTransactionFilters({ flag: "flagged" }).flag).toBe("flagged");
    expect(parseTransactionFilters({ flag: "unflagged" }).flag).toBe("unflagged");
    expect(parseTransactionFilters({ flag: "red" }).flag).toBe("RED");
    expect(parseTransactionFilters({ flag: "PURPLE" }).flag).toBe("PURPLE");
    expect(parseTransactionFilters({ flag: "pink" }).flag).toBe("");
    expect(parseTransactionFilters({}).flag).toBe("");
  });

  it("writes a color as lowercase in the URL and drops the param for all", () => {
    expect(flagFilterParam("RED")).toBe("red");
    expect(flagFilterParam("flagged")).toBe("flagged");
    expect(flagFilterParam("")).toBeNull();
  });

  it("builds the where clause for each value", () => {
    const where = (flag: string) =>
      transactionFiltersWhere(parseTransactionFilters({ flag })).flag;
    expect(where("flagged")).toEqual({ not: null });
    expect(where("unflagged")).toBeNull();
    expect(where("blue")).toBe("BLUE");
    expect(where("")).toBeUndefined();
  });

  it("treats a hand-built filter without a flag as all", () => {
    const { flag: _flag, ...withoutFlag } = parseTransactionFilters({});
    expect(transactionFiltersWhere(withoutFlag).flag).toBeUndefined();
    expect(hasActiveTransactionFilters(withoutFlag)).toBe(false);
  });

  it("combines with the other filters", () => {
    expect(
      transactionFiltersWhere(
        parseTransactionFilters({ flag: "red", category: "cat-1", direction: "outflow" }),
      ),
    ).toEqual({ flag: "RED", categoryId: "cat-1", amount: { lt: 0 } });
  });

  it("counts as an active filter", () => {
    expect(hasActiveTransactionFilters(parseTransactionFilters({ flag: "unflagged" }))).toBe(true);
  });
});
