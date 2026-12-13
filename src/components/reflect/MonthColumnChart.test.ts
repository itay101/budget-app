import { tooltipPlacement } from "@/components/reflect/MonthColumnChart";

describe("tooltipPlacement", () => {
  it("holds the first and last month's tooltip inside the plot", () => {
    expect(tooltipPlacement(0, 12)).toBe("start-0");
    expect(tooltipPlacement(11, 12)).toBe("end-0");
  });

  it("centres every other month's tooltip, and a lone month's", () => {
    expect(tooltipPlacement(5, 12)).toBe("left-1/2 -translate-x-1/2");
    expect(tooltipPlacement(0, 1)).toBe("left-1/2 -translate-x-1/2");
  });
});
