/**
 * @jest-environment jsdom
 *
 * The budget row's Target cell (#171), rendered the same way as
 * MonthHeader.test.tsx (no @testing-library/react in this repo).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TargetCell, type TargetAssign } from "@/components/TargetCell";
import { ReadyToAssignProvider } from "@/components/ReadyToAssignContext";
import { needFor, targetStatus, type Target } from "@/lib/targets";
import { cardBalanceNeed } from "@/lib/cardPayments";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const oct = new Date(Date.UTC(2026, 9, 1));
const monthly: Target = { kind: "SET_ASIDE", cadence: "MONTHLY", amount: 400000, weekday: null, dueDay: 15, dueDate: null };

const noop = jest.fn((_formData: FormData) => Promise.resolve({ applied: [], skipped: [] }));
const autoAssign = { categories: [], limit: 0, run: noop, undo: noop };

function render(
  numbers: { target: Target | null; carriedIn?: number; budgeted?: number; activity?: number; snoozed?: boolean },
  assign?: TargetAssign,
) {
  const carriedIn = numbers.carriedIn ?? 0;
  const budgeted = numbers.budgeted ?? 0;
  const available = carriedIn + budgeted + (numbers.activity ?? 0);
  const funding = { carriedIn, assigned: budgeted, snoozed: numbers.snoozed };
  const need = numbers.target ? needFor(numbers.target, funding, oct) : null;
  const row = { target: numbers.target, need, carriedIn, budgeted, available };
  const onToggle = jest.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <ReadyToAssignProvider total={500_000} autoAssign={autoAssign}>
        <TargetCell
          row={row}
          status={targetStatus(numbers.target, need, { ...funding, available })}
          month="2026-10"
          currency="USD"
          open={false}
          onToggle={onToggle}
          assign={assign}
        />
      </ReadyToAssignProvider>,
    );
  });
  return { onToggle };
}

const text = () => container.textContent?.replace(/[⁦⁩]/g, "");

describe("TargetCell", () => {
  it("offers Add target without one, and toggles the editor", () => {
    const { onToggle } = render({ target: null });
    const button = container.querySelector("button")!;
    expect(button.textContent).toContain("Add target");
    act(() => button.click());
    expect(onToggle).toHaveBeenCalled();
  });

  it("opens Move money into the category from the \"more\" chip, with what it still needs filled in (#399)", () => {
    const assign: TargetAssign = {
      categoryId: "rent",
      categoryName: "Rent",
      available: 250_000,
      groups: [{ id: "g-1", name: "Bills", categories: [{ id: "power", name: "Power", available: 80_000 }] }],
      transferAvailable: jest.fn(),
    };
    const { onToggle } = render({ target: monthly, budgeted: 250000 }, assign);
    // The amount in the tooltip is wrapped in direction marks, like every amount on the page.
    const chip = container.querySelector<HTMLButtonElement>('button[title^="Assign"]')!;
    expect(chip.title.replace(/[⁦⁩]/g, "")).toBe("Assign $150.00 to this category");
    expect(chip.textContent?.replace(/[⁦⁩]/g, "")).toContain("$150.00 more");
    act(() => chip.click());

    expect(onToggle).not.toHaveBeenCalled();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.querySelector<HTMLInputElement>('input[name="amount"]')!.value).toBe("150.00");
    // It only brings money in, so there's no Out of / Into switch, like YNAB.
    expect(dialog.querySelector('[role="radiogroup"]')).toBeNull();
    expect(dialog.querySelector("label[for='other-rent']")!.textContent).toBe("From");
    expect(dialog.querySelector<HTMLSelectElement>('select[name="other"]')!.options[0].textContent).toContain("Ready to Assign");
  });

  it("keeps the chip inside the editor button when it can't fund the category", () => {
    const { onToggle } = render({ target: monthly, budgeted: 250000 });
    expect(container.querySelector('button[title^="Assign"]')).toBeNull();
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Edit target: Underfunded"]')!;
    expect(button.textContent?.replace(/[⁦⁩]/g, "")).toContain("$150.00 more");
    act(() => button.click());
    expect(onToggle).toHaveBeenCalled();
  });

  it("shows an underfunded target's progress, due day and what it still needs", () => {
    render({ target: monthly, budgeted: 250000 });
    expect(text()).toContain("$250.00 of $400.00");
    expect(text()).toContain("by the 15th");
    expect(text()).toContain("$150.00 more");
    expect(container.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("63");
  });

  it("hides the chip on a funded or overfunded target but keeps its status in the button's name (#415)", () => {
    render({ target: monthly, budgeted: 400000 });
    expect(text()).not.toContain("Funded");
    expect(container.querySelector('button[aria-label="Edit target: Funded"]')).not.toBeNull();
    expect(text()).toContain("$400.00 of $400.00");
    act(() => root.unmount());
    container.remove();
    render({ target: monthly, budgeted: 500000 });
    expect(text()).not.toContain("Overfunded");
    expect(container.querySelector('button[aria-label="Edit target: Overfunded"]')).not.toBeNull();
  });

  it("labels a snoozed target", () => {
    render({ target: monthly, snoozed: true });
    expect(text()).toContain("Snoozed");
  });

  it("shows how far an overspent category went past 100%", () => {
    render({ target: monthly, budgeted: 400000, activity: -500000 });
    expect(text()).toContain("+$100.00 · 125%");
    expect(text()).toContain("Overspent");
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toMatch(/^Overspent/);
  });

  it("shows an overspent category without a target too", () => {
    render({ target: null, activity: -20000 });
    expect(text()).toContain("+$20.00");
    expect(text()).not.toContain("Add target");
  });

  it("shows a Payment Category with no target against what its card owes (ADR 0042)", () => {
    const need = cardBalanceNeed({ owed: 300000, available: 100000, assigned: 0 });
    const row = { target: null, need, carriedIn: 0, budgeted: 0, available: 100000 };
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
      root = createRoot(container);
      root.render(
        <TargetCell
          row={row}
          status={targetStatus(null, need, { carriedIn: 0, assigned: 0, available: 100000 })}
          month="2026-10"
          currency="USD"
          open={false}
          onToggle={jest.fn()}
        />,
      );
    });
    expect(text()).toContain("$100.00 of $300.00");
    expect(text()).toContain("What the card owes");
    expect(text()).toContain("$200.00 more");
    expect(text()).not.toContain("Add target");
  });
});
