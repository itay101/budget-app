/**
 * @jest-environment jsdom
 *
 * The split editor under a register row (#244). Rendered through
 * react-dom's client root + act, like AddFormPopover.test.tsx (no
 * @testing-library/react in this repo).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SplitLineListRow, SplitLinesEditor, SplitLinesToggle } from "@/components/SplitLinesEditor";
import { blankSplitLine, type SplitLineDraft } from "@/lib/splitLines";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const categoryGroups = [
  { id: "g", name: "Everyday", categories: [{ id: "groceries", name: "Groceries" }, { id: "household", name: "Household" }] },
];
const transferAccounts = [
  { id: "savings", name: "Savings", onBudget: true },
  { id: "brokerage", name: "Brokerage", onBudget: false },
];

function renderEditor(lines: SplitLineDraft[], total: number, onChange = jest.fn()) {
  act(() => {
    root.render(
      <SplitLinesEditor
        lines={lines}
        onChange={onChange}
        total={total}
        categoryGroups={categoryGroups}
        transferAccounts={transferAccounts}
        accountOnBudget
        currency="USD"
      />,
    );
  });
  return onChange;
}

function setValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
  act(() => {
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

function remaining(): string {
  return container.querySelector('[data-testid="split-remaining"]')!.textContent!;
}

describe("SplitLinesEditor (#244)", () => {
  it("shows what's left to put on a line", () => {
    renderEditor([{ ...blankSplitLine(), outflow: "60" }, blankSplitLine()], -100_000);
    expect(remaining()).toBe("Remaining: -$40.00");
    expect(container.querySelectorAll('[data-testid="split-line"]')).toHaveLength(2);
  });

  it("reads zero once the lines add up", () => {
    renderEditor([{ ...blankSplitLine(), outflow: "60" }, { ...blankSplitLine(), outflow: "40" }], -100_000);
    expect(remaining()).toBe("Remaining: $0.00");
  });

  it("edits a line's amount, clearing its other side", () => {
    const lines = [{ ...blankSplitLine(), inflow: "5" }, blankSplitLine()];
    const onChange = renderEditor(lines, -100_000);
    setValue(container.querySelectorAll<HTMLInputElement>('input[aria-label="Line outflow"]')[0], "60");
    expect(onChange).toHaveBeenLastCalledWith([{ ...lines[0], outflow: "60", inflow: "" }, lines[1]]);
  });

  it("adds and removes lines", () => {
    const lines = [blankSplitLine(), { ...blankSplitLine(), memo: "second" }];
    const onChange = renderEditor(lines, 0);
    act(() => {
      [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Add line"))!.click();
    });
    expect(onChange).toHaveBeenLastCalledWith([...lines, blankSplitLine()]);
    act(() => {
      container.querySelector<HTMLButtonElement>('button[title="Remove line"]')!.click();
    });
    expect(onChange).toHaveBeenLastCalledWith([lines[1]]);
  });

  it("clears the category of an on ↔ on Transfer line and shows none", () => {
    const lines = [{ ...blankSplitLine(), categoryId: "groceries" }, blankSplitLine()];
    const onChange = renderEditor(lines, 0);
    setValue(container.querySelectorAll<HTMLSelectElement>('select[aria-label="Line transfer"]')[0], "savings");
    expect(onChange).toHaveBeenLastCalledWith([{ ...lines[0], transferAccountId: "savings", categoryId: "" }, lines[1]]);

    renderEditor([{ ...lines[0], transferAccountId: "savings", categoryId: "" }, lines[1]], 0);
    expect(container.querySelectorAll('select[aria-label="Line category"]')).toHaveLength(1);
    expect(container.textContent).toContain("No category");
  });

  it("keeps the category of an on ↔ off Transfer line, which the on-budget side needs", () => {
    const lines = [{ ...blankSplitLine(), categoryId: "groceries" }, blankSplitLine()];
    const onChange = renderEditor(lines, 0);
    setValue(container.querySelectorAll<HTMLSelectElement>('select[aria-label="Line transfer"]')[0], "brokerage");
    expect(onChange).toHaveBeenLastCalledWith([{ ...lines[0], transferAccountId: "brokerage" }, lines[1]]);
  });
});

describe("SplitLineListRow (#244)", () => {
  it("shows the line with its split's payee, and opens the split", () => {
    const onShowSplit = jest.fn();
    act(() => {
      root.render(
        <SplitLineListRow
          date="2026-12-05T00:00:00.000Z"
          payeeName="Costco"
          categoryName="Groceries"
          memo="Food"
          amount={-60_000}
          currency="USD"
          onShowSplit={onShowSplit}
        />,
      );
    });
    const text = container.textContent!;
    for (const part of ["2026-12-05", "Costco", "Groceries", "Split line", "Food", "-$60.00"]) {
      expect(text).toContain(part);
    }
    act(() => {
      [...container.querySelectorAll("button")].find((b) => b.textContent === "Show split")!.click();
    });
    expect(onShowSplit).toHaveBeenCalled();
  });
});

describe("SplitLinesToggle (#258)", () => {
  function renderToggle(open: boolean, onToggle = jest.fn()) {
    act(() => {
      root.render(<SplitLinesToggle count={3} open={open} onToggle={onToggle} />);
    });
    return { button: container.querySelector("button")!, onToggle };
  }

  it("offers to show the lines, with their count, while they're folded away", () => {
    const { button, onToggle } = renderToggle(false);
    expect(button.textContent).toContain("Show 3 lines");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    act(() => button.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("offers to hide them while they're open", () => {
    const { button } = renderToggle(true);
    expect(button.textContent).toContain("Hide lines");
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });
});
