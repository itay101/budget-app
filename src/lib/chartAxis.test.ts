import { axisTicks, formatAxisMilliunits, signedAxisTicks } from "@/lib/chartAxis";

const strip = (s: string) => s.replace(/[⁦⁩]/g, "");

describe("axisTicks", () => {
  it("steps on 1, 2 or 5 × a power of ten, ending at or above the max", () => {
    expect(axisTicks(37_000_000)).toEqual([0, 10_000_000, 20_000_000, 30_000_000, 40_000_000]);
    expect(axisTicks(67_480_540)).toEqual([0, 20_000_000, 40_000_000, 60_000_000, 80_000_000]);
    expect(axisTicks(8_500_000)).toEqual([0, 5_000_000, 10_000_000]);
  });

  it("lands exactly on a round max without an extra step", () => {
    expect(axisTicks(20_000_000)).toEqual([0, 5_000_000, 10_000_000, 15_000_000, 20_000_000]);
  });

  it("never steps by less than one whole unit", () => {
    expect(axisTicks(2_500)).toEqual([0, 1_000, 2_000, 3_000]);
    expect(axisTicks(1)).toEqual([0, 1_000]);
  });

  it("keeps to the target number of steps", () => {
    for (const max of [1, 999, 12_345, 4_000_001, 99_999_999, 123_456_789_012]) {
      expect(axisTicks(max).length - 1).toBeLessThanOrEqual(4);
      expect(axisTicks(max).at(-1)!).toBeGreaterThanOrEqual(max);
    }
  });

  it("is just zero when there's nothing to plot", () => {
    expect(axisTicks(0)).toEqual([0]);
    expect(axisTicks(-5_000)).toEqual([0]);
  });
});

describe("signedAxisTicks", () => {
  it("matches axisTicks when nothing is below zero", () => {
    expect(signedAxisTicks(0, 37_000_000)).toEqual(axisTicks(37_000_000));
    expect(signedAxisTicks(5_000_000, 37_000_000)).toEqual(axisTicks(37_000_000));
  });

  it("steps below zero on the same step, with zero always a tick", () => {
    expect(signedAxisTicks(-3_000_000, 37_000_000)).toEqual([
      -10_000_000, 0, 10_000_000, 20_000_000, 30_000_000, 40_000_000,
    ]);
  });

  it("runs only below zero when everything is negative", () => {
    expect(signedAxisTicks(-8_500_000, -1_000_000)).toEqual([-10_000_000, -5_000_000, 0]);
  });

  it("is just zero when there's nothing to plot", () => {
    expect(signedAxisTicks(0, 0)).toEqual([0]);
  });
});

describe("formatAxisMilliunits", () => {
  it("shortens large amounts", () => {
    expect(strip(formatAxisMilliunits(0))).toBe("$0");
    expect(strip(formatAxisMilliunits(500_000))).toBe("$500");
    expect(strip(formatAxisMilliunits(20_000_000))).toBe("$20K");
    expect(strip(formatAxisMilliunits(1_500_000_000))).toBe("$1.5M");
  });

  it("keeps the amount left to right inside right-to-left text", () => {
    expect(formatAxisMilliunits(20_000_000, "ILS")).toMatch(/^⁦.*⁩$/);
  });
});
