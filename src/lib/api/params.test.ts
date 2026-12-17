import { ApiError } from "@/lib/api/errors";
import { parseIsoDate } from "@/lib/budgetMonth";
import { parseApiMonth, parseBooleanParam, parseTransactionListParams } from "@/lib/api/params";

describe("parseIsoDate", () => {
  it("parses a real day as its UTC midnight", () => {
    expect(parseIsoDate("2026-12-17")).toEqual(new Date("2026-12-17T00:00:00Z"));
  });

  it("refuses malformed dates and days that don't exist", () => {
    expect(parseIsoDate("2026-02-30")).toBeNull();
    expect(parseIsoDate("2026-13-01")).toBeNull();
    expect(parseIsoDate("2026-12")).toBeNull();
    expect(parseIsoDate("17/12/2026")).toBeNull();
  });
});

describe("parseApiMonth", () => {
  const now = new Date("2026-12-17T10:00:00Z");

  it("reads 'current' as this month", () => {
    expect(parseApiMonth("current", now)).toEqual(new Date("2026-12-01T00:00:00Z"));
  });

  it("reads a date in the month, as YNAB sends it, or YYYY-MM", () => {
    expect(parseApiMonth("2026-11-01", now)).toEqual(new Date("2026-11-01T00:00:00Z"));
    expect(parseApiMonth("2026-11-20", now)).toEqual(new Date("2026-11-01T00:00:00Z"));
    expect(parseApiMonth("2026-11", now)).toEqual(new Date("2026-11-01T00:00:00Z"));
  });

  it("answers 400 for anything else", () => {
    for (const input of ["next", "2026-02-30", "2026"]) {
      expect(() => parseApiMonth(input, now)).toThrow(ApiError);
      try {
        parseApiMonth(input, now);
      } catch (err) {
        expect((err as ApiError).status).toBe(400);
      }
    }
  });
});

describe("parseTransactionListParams", () => {
  it("reads since_date and type", () => {
    expect(
      parseTransactionListParams(new URLSearchParams("since_date=2026-12-01&type=unapproved")),
    ).toEqual({ sinceDate: new Date("2026-12-01T00:00:00Z"), type: "unapproved" });
  });

  it("defaults both to null and ignores last_knowledge_of_server", () => {
    expect(parseTransactionListParams(new URLSearchParams("last_knowledge_of_server=5"))).toEqual({
      sinceDate: null,
      type: null,
    });
  });

  it("answers 400 for a bad date or an unknown type", () => {
    expect(() => parseTransactionListParams(new URLSearchParams("since_date=yesterday"))).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => parseTransactionListParams(new URLSearchParams("type=deleted"))).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });
});

describe("parseBooleanParam", () => {
  it("accepts true and 1 only", () => {
    expect(parseBooleanParam("true")).toBe(true);
    expect(parseBooleanParam("1")).toBe(true);
    expect(parseBooleanParam("false")).toBe(false);
    expect(parseBooleanParam(null)).toBe(false);
  });
});
