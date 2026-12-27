import {
  MAX_SORT_NAME_LENGTH,
  MAX_SORT_PAYEES,
  SORT_INSTRUCTIONS,
  buildSortPrompt,
  groupsFromAnswer,
  normalizeSortAnswer,
  parseSortNames,
  payeesToSort,
  sortRequestNames,
} from "./payeeSorting";
import type { PayeeSpend } from "./statementSpending";

const payee = (key: string, name = key, cardLump = false): PayeeSpend => ({
  key,
  name,
  total: 1,
  count: 1,
  cardLump,
  byMonth: { "2026-06": 1 },
  largest: { date: "2026-06-01", amount: 1 },
});
const env = { AI_GATEWAY_API_KEY: "key" };

describe("payeesToSort / sortRequestNames", () => {
  it("sends names only, without card lines, cut to length, the biggest first up to the limit", () => {
    const many = Array.from({ length: MAX_SORT_PAYEES + 5 }, (_, i) => payee(`p${i}`));
    expect(payeesToSort([payee("card:x", "Isracard", true), ...many])).toHaveLength(MAX_SORT_PAYEES);
    expect(payeesToSort([payee("card:x", "Isracard", true), payee("a")]).map((p) => p.key)).toEqual(["a"]);
    expect(sortRequestNames([payee("long", "x".repeat(90))])[0]).toHaveLength(MAX_SORT_NAME_LENGTH);
  });
});

describe("parseSortNames", () => {
  it("is off without a Gateway credential", () => {
    expect(parseSortNames(["Shufersal"], {})).toBeNull();
  });

  it("checks the limits", () => {
    expect(parseSortNames(["Shufersal", "Netflix"], env)).toEqual(["Shufersal", "Netflix"]);
    expect(parseSortNames([], env)).toBeNull();
    expect(parseSortNames("Shufersal", env)).toBeNull();
    expect(parseSortNames([""], env)).toBeNull();
    expect(parseSortNames([3], env)).toBeNull();
    expect(parseSortNames(["x".repeat(MAX_SORT_NAME_LENGTH + 1)], env)).toBeNull();
    expect(parseSortNames(Array.from({ length: MAX_SORT_PAYEES + 1 }, () => "x"), env)).toBeNull();
  });
});

describe("the prompt", () => {
  it("lists every group and sends only the names", () => {
    expect(SORT_INSTRUCTIONS).toContain("- groceries:");
    expect(SORT_INSTRUCTIONS).toContain("- notSpending:");
    expect(buildSortPrompt(["Shufersal"])).toBe('Payees:\n["Shufersal"]');
  });
});

describe("normalizeSortAnswer / groupsFromAnswer", () => {
  it("keeps one known group per index and drops anything else", () => {
    const answer = normalizeSortAnswer(
      {
        groups: [
          { index: 0, group: "groceries" },
          { index: 1, group: "made-up" },
          { index: 7, group: "dining" },
          { index: 2.5, group: "dining" },
          { index: 2, group: "subscriptions" },
        ],
      },
      3,
    );
    expect(answer).toEqual(["groceries", null, "subscriptions"]);
    expect(groupsFromAnswer([payee("a"), payee("b"), payee("c")], answer)).toEqual({ a: "groceries", c: "subscriptions" });
  });

  it("gives nothing for a missing or malformed answer", () => {
    expect(normalizeSortAnswer(null, 2)).toEqual([null, null]);
    expect(normalizeSortAnswer({ groups: "no" }, 1)).toEqual([null]);
  });
});
