import {
  findDuplicateRenameRule,
  isRenameRuleKind,
  pickRenameRule,
  renameRuleKey,
  renameRuleMatches,
} from "./payeeRenameRules";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

describe("renameRuleKey", () => {
  it("trims, collapses spaces and ignores case", () => {
    expect(renameRuleKey("  AMZN   Mktp\tUS ")).toBe("amzn mktp us");
  });
});

describe("isRenameRuleKind", () => {
  it("accepts the four kinds and nothing else", () => {
    for (const kind of ["IS", "CONTAINS", "STARTS_WITH", "ENDS_WITH"]) expect(isRenameRuleKind(kind)).toBe(true);
    expect(isRenameRuleKind("REGEX")).toBe(false);
    expect(isRenameRuleKind(undefined)).toBe(false);
  });
});

describe("renameRuleMatches (#276 / ADR 0021)", () => {
  const name = "AMZN Mktp US*2K4";

  it.each([
    ["IS", "amzn mktp us*2k4", true],
    ["IS", "amzn mktp", false],
    ["CONTAINS", "mktp", true],
    ["CONTAINS", "shufersal", false],
    ["STARTS_WITH", "AMZN", true],
    ["STARTS_WITH", "mktp", false],
    ["ENDS_WITH", "*2K4", true],
    ["ENDS_WITH", "amzn", false],
  ] as const)("%s %j → %s", (kind, text, expected) => {
    expect(renameRuleMatches({ kind, text }, name)).toBe(expected);
  });

  it("ignores extra spaces on either side", () => {
    expect(renameRuleMatches({ kind: "IS", text: "amzn  mktp" }, "  AMZN Mktp ")).toBe(true);
  });

  it("never matches with an empty text", () => {
    expect(renameRuleMatches({ kind: "CONTAINS", text: "   " }, name)).toBe(false);
  });
});

describe("pickRenameRule (#276 / ADR 0021)", () => {
  it("returns null when no rule matches", () => {
    expect(pickRenameRule([{ kind: "CONTAINS", text: "netflix", createdAt: at(1) }], "AMZN")).toBeNull();
  });

  it("prefers an IS rule over a longer CONTAINS rule", () => {
    const is = { kind: "IS" as const, text: "amzn", createdAt: at(5) };
    const contains = { kind: "CONTAINS" as const, text: "amz", createdAt: at(1) };
    const starts = { kind: "STARTS_WITH" as const, text: "amzn", createdAt: at(1) };
    expect(pickRenameRule([contains, starts, is], "AMZN")).toBe(is);
  });

  it("then prefers the longest text", () => {
    const short = { kind: "CONTAINS" as const, text: "amzn", createdAt: at(1) };
    const long = { kind: "STARTS_WITH" as const, text: "amzn mktp", createdAt: at(9) };
    expect(pickRenameRule([short, long], "AMZN Mktp US")).toBe(long);
  });

  it("then the oldest rule, whatever order they come in", () => {
    const older = { kind: "CONTAINS" as const, text: "mktp", createdAt: at(1) };
    const newer = { kind: "ENDS_WITH" as const, text: "mktp", createdAt: at(2) };
    expect(pickRenameRule([newer, older], "AMZN Mktp")).toBe(older);
    expect(pickRenameRule([older, newer], "AMZN Mktp")).toBe(older);
  });
});

describe("findDuplicateRenameRule", () => {
  const rules = [
    { id: "r1", kind: "CONTAINS" as const, text: "AMZN" },
    { id: "r2", kind: "IS" as const, text: "Netflix" },
  ];

  it("finds a rule of the same kind and text, in any case or spacing", () => {
    expect(findDuplicateRenameRule(rules, { kind: "CONTAINS", text: " amzn " })).toBe(rules[0]);
  });

  it("ignores a rule of another kind", () => {
    expect(findDuplicateRenameRule(rules, { kind: "STARTS_WITH", text: "amzn" })).toBeNull();
  });

  it("ignores the rule being edited", () => {
    expect(findDuplicateRenameRule(rules, { kind: "CONTAINS", text: "amzn" }, "r1")).toBeNull();
  });
});
