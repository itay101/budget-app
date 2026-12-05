import {
  FLAG_COLORS,
  FLAG_NAME_MAX_LENGTH,
  flagColorName,
  flagLabel,
  flagNameAuditField,
  normalizeFlagName,
  parseFlagColor,
} from "./flags";

describe("flags (#245)", () => {
  it("lists YNAB's six colors in picker order", () => {
    expect(FLAG_COLORS).toEqual(["RED", "ORANGE", "YELLOW", "GREEN", "BLUE", "PURPLE"]);
  });

  it("parses a color case-insensitively and rejects anything else", () => {
    expect(parseFlagColor("red")).toBe("RED");
    expect(parseFlagColor(" Green ")).toBe("GREEN");
    expect(parseFlagColor("pink")).toBeNull();
    expect(parseFlagColor("")).toBeNull();
    expect(parseFlagColor(null)).toBeNull();
  });

  it("trims a name, caps its length, and treats blank as unnamed", () => {
    expect(normalizeFlagName("  Reimburse ")).toBe("Reimburse");
    expect(normalizeFlagName("   ")).toBeNull();
    expect(normalizeFlagName(null)).toBeNull();
    expect(normalizeFlagName("x".repeat(60))).toHaveLength(FLAG_NAME_MAX_LENGTH);
  });

  it("labels a flag with the Budget's name, else the color's name", () => {
    expect(flagColorName("YELLOW")).toBe("Yellow");
    expect(flagLabel("RED", { RED: "Reimburse" })).toBe("Reimburse");
    expect(flagLabel("BLUE", { RED: "Reimburse" })).toBe("Blue");
  });

  it("audits a color name under flagName.<color>", () => {
    expect(flagNameAuditField("ORANGE")).toBe("flagName.orange");
  });
});
