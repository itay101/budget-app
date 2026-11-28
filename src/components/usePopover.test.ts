import { popoverPosition } from "./usePopover";

// A 1024 × 768 viewport; the panel is 256 wide.
const viewport = { width: 1024, height: 768 };
const trigger = (top: number, left = 600) => ({ top, bottom: top + 20, left, right: left + 80 });

describe("popoverPosition", () => {
  it("opens below the trigger when the panel fits", () => {
    expect(popoverPosition(trigger(100), viewport, 256, 200, "left")).toEqual({ top: 124, left: 600 });
  });

  it("flips above the trigger when the panel would run off the bottom (#226)", () => {
    // Below would end at 704 + 4 + 200 = 908 > 760; above starts at 700 − 4 − 200 = 496.
    expect(popoverPosition(trigger(700), viewport, 256, 200, "left")).toEqual({ top: 496, left: 600 });
  });

  it("keeps a panel taller than either side on screen", () => {
    expect(popoverPosition(trigger(300), viewport, 256, 700, "left")).toEqual({ top: 60, left: 600 });
  });

  it("places an unmeasured panel below, and right-aligns within the viewport edges", () => {
    expect(popoverPosition(trigger(700), viewport, 256, 0, "left").top).toBe(724);
    expect(popoverPosition(trigger(100, 950), viewport, 256, 200, "right").left).toBe(760);
    expect(popoverPosition(trigger(100, 0), viewport, 256, 200, "left").left).toBe(8);
  });
});
