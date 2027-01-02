/**
 * @jest-environment jsdom
 *
 * Rendered the same way as MonthHeader.test.tsx (no @testing-library/react
 * in this repo): the drawer is portaled to document.body.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReadyToAssignPill } from "@/components/ReadyToAssignPill";
import type { NextMonthWarning, ReadyToAssignBreakdown } from "@/lib/readyToAssign";
import type { MonthSummary } from "@/lib/monthSummary";
import { UserError } from "@/lib/userError";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function breakdown(overrides: Partial<ReadyToAssignBreakdown>): ReadyToAssignBreakdown {
  return {
    leftOver: 0,
    inflow: 0,
    overspent: 0,
    assigned: 0,
    assignedFuture: 0,
    total: 0,
    state: "zero",
    ...overrides,
  };
}

const categoryOptions = [
  {
    id: "g-1",
    name: "Bills",
    categories: [
      { id: "rent", name: "Rent", available: 10_000 },
      { id: "power", name: "Power", available: -5_000 },
    ],
  },
];
const emptySummary: MonthSummary = {
  carriedOver: 0,
  assigned: 0,
  activity: 0,
  available: 0,
  cashOverspending: 0,
  creditOverspending: 0,
  underfunded: 0,
  costToBeMe: 0,
  nextMonthCostToBeMe: null,
  expectedIncome: null,
  expectedIncomeLeftOver: null,
};

const transferAvailable = jest.fn((_formData: FormData) => Promise.resolve());
const setExpectedIncome = jest.fn((_formData: FormData) => Promise.resolve());

function render(
  value: ReadyToAssignBreakdown,
  isPast = false,
  warning: NextMonthWarning | null = null,
  summary: MonthSummary = emptySummary,
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <ReadyToAssignPill
        breakdown={value}
        currency="USD"
        month="2026-11"
        monthName="November 2026"
        nextMonthName="December 2026"
        previousMonthName="October 2026"
        isPast={isPast}
        categoryOptions={categoryOptions}
        transferAvailable={transferAvailable}
        setExpectedIncome={setExpectedIncome}
        nextMonthWarning={warning}
        summary={summary}
      />,
    ),
  );
  return container.querySelector("button")!;
}

function openDrawer(pill: HTMLButtonElement) {
  act(() => pill.click());
  return document.querySelector('[role="dialog"]') as HTMLElement;
}

describe("ReadyToAssignPill", () => {
  it.each([
    ["positive", 125_500, "$125.50", "Ready to Assign", "bg-target-funded-bg"],
    ["zero", 0, "$0.00", "All Money Assigned", "bg-neutral-100"],
    ["negative", -40_000, "-$40.00", "You assigned more than you have", "bg-target-overspent-bg"],
  ] as const)("shows the %s state's amount, label and colour", (state, total, amount, label, fill) => {
    const pill = render(breakdown({ state, total }));
    expect(pill.textContent).toContain(amount);
    expect(pill.textContent).toContain(label);
    expect(pill.className).toContain(fill);
  });

  it("opens a drawer whose signed Breakdown lines lead to the total", () => {
    const pill = render(
      breakdown({
        leftOver: 20_000,
        inflow: 100_000,
        overspent: 5_000,
        assigned: 90_000,
        assignedFuture: 10_000,
        total: 15_000,
        state: "positive",
      }),
    );
    const drawer = openDrawer(pill);

    const lines = [...drawer.querySelectorAll("dl > div")].map((row) => row.textContent);
    expect(lines).toEqual([
      "Unassigned from October 2026+$20.00",
      "Inflow: Ready to Assign in November 2026+$100.00",
      "Cash overspending in October 2026−$5.00",
      "Assigned in November 2026−$90.00",
      "Assigned in future months−$10.00",
      "Ready to Assign=$15.00",
    ]);
    expect(drawer.textContent).toContain("Give it a job before you spend it");
  });

  it("shows a negative left-over as a subtraction and drops the future line in a past month", () => {
    const drawer = openDrawer(render(breakdown({ leftOver: -20_000, total: -20_000, state: "negative" }), true));

    const lines = [...drawer.querySelectorAll("dl > div")].map((row) => row.textContent);
    expect(lines[0]).toBe("Unassigned from October 2026−$20.00");
    expect(lines.some((line) => line?.startsWith("Assigned in future months"))).toBe(false);
  });

  it("closes on Escape", () => {
    openDrawer(render(breakdown({})));
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("stays open when Escape comes from a popover opened over it (#226)", () => {
    openDrawer(render(breakdown({})));
    // Move Money's popover portals to document.body and closes itself on Escape.
    const popover = document.createElement("div");
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", "Move money for Utilities");
    const input = document.createElement("input");
    popover.appendChild(input);
    document.body.appendChild(popover);
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector('[aria-labelledby="ready-to-assign-title"]')).not.toBeNull();
    popover.remove();
  });

  it("shows a red dot on the pill and a callout in the drawer for the Next-Month Warning", () => {
    const warning: NextMonthWarning = {
      nextMonthReadyToAssign: -150_000,
      cashOverspending: 200_000,
      categories: [
        { id: "power", name: "Power", overspending: 200_000 },
        { id: null, name: "Uncategorized", overspending: 5_000 },
      ],
      moreCount: 2,
    };
    const pill = render(breakdown({ total: 50_000, state: "positive" }), false, warning);
    expect(pill.getAttribute("title")).toBe("Next month will start negative");
    expect(pill.querySelector('[aria-hidden="true"]')).not.toBeNull();

    const drawer = openDrawer(pill);
    const callout = drawer.querySelector('[aria-label="Next-month Ready to Assign warning"]')!;
    expect(callout.textContent).toContain("December 2026 will start at -$150.00");
    expect(callout.textContent).toContain("$200.00 of cash overspending in November 2026");
    expect(callout.textContent).toContain("Move money from other categories to cover it");
    expect(callout.textContent).toContain("Power");
    expect(callout.textContent).toContain("+2 more");
    const uncategorized = callout.querySelector('a[href*="category=__uncategorized__"]');
    expect(uncategorized?.textContent).toContain("Uncategorized");
  });

  it("hides the warning chrome when there is none", () => {
    const pill = render(breakdown({ total: 50_000, state: "positive" }));
    expect(pill.getAttribute("title")).toBeNull();
    const drawer = openDrawer(pill);
    expect(drawer.querySelector('[aria-label="Next-month Ready to Assign warning"]')).toBeNull();
  });
});

describe("ReadyToAssignPill's Assign money form", () => {
  function assignForm(total: number) {
    const drawer = openDrawer(render(breakdown({ total, state: total > 0 ? "positive" : total < 0 ? "negative" : "zero" })));
    return drawer.querySelector('form[aria-label="Assign money"]') as HTMLFormElement;
  }

  function setAmount(form: HTMLFormElement, value: string) {
    const input = form.querySelector('input[name="amount"]') as HTMLInputElement;
    // React tracks the value itself; go through the native setter so onChange fires.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("prefills all of a positive Ready to Assign and previews both figures", () => {
    const form = assignForm(15_000);
    expect((form.querySelector('input[name="amount"]') as HTMLInputElement).value).toBe("15");

    const preview = [...form.querySelectorAll('[aria-label="After assigning"] > p')].map((row) => row.textContent);
    expect(preview).toEqual(["Ready to Assign after$0.00", "Rent after$25.00"]);
    expect(form.textContent).not.toContain("assigns more than you have");
  });

  it("leaves the amount empty when there's nothing to assign", () => {
    const form = assignForm(-5_000);
    expect((form.querySelector('input[name="amount"]') as HTMLInputElement).value).toBe("");
  });

  it("turns the preview red when assigning more than there is, and still allows it", async () => {
    const form = assignForm(15_000);
    setAmount(form, "20");

    expect(form.textContent).toContain("Ready to Assign after-$5.00");
    expect(form.querySelector('[role="status"]')!.textContent).toBe(
      "This assigns more than you have. You can still do it.",
    );
    const assign = form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(assign.disabled).toBe(false);

    transferAvailable.mockClear();
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const data = transferAvailable.mock.calls[0][0];
    expect([data.get("fromCategoryId"), data.get("toCategoryId"), data.get("amount"), data.get("month")]).toEqual([
      "READY_TO_ASSIGN",
      "rent",
      "20",
      "2026-11",
    ]);
  });

  it("stays open with the reason when the assignment is refused", async () => {
    const form = assignForm(15_000);
    const refusal = new UserError("transactionCantBeLinked");
    transferAvailable.mockRejectedValueOnce(refusal);
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(form.isConnected).toBe(true);
    expect(form.querySelector('[role="alert"]')!.textContent).toBe(refusal.message);
  });
});

describe("ReadyToAssignPill's Month summary (#227)", () => {
  const summary: MonthSummary = {
    carriedOver: 20_000,
    assigned: 50_000,
    activity: -80_000,
    available: -10_000,
    cashOverspending: 4_000,
    creditOverspending: 6_000,
    underfunded: 34_000,
    costToBeMe: 90_000,
    nextMonthCostToBeMe: 120_000,
    expectedIncome: null,
    expectedIncomeLeftOver: null,
  };

  function summarySection(value: MonthSummary) {
    const drawer = openDrawer(render(breakdown({}), false, null, value));
    return drawer.querySelector('details[aria-label="Month summary"]') as HTMLDetailsElement;
  }

  const lines = (section: HTMLElement) => [...section.querySelectorAll("tr")].map((row) => row.textContent);

  it("lists the lines in order below the Breakdown, outside its description list", () => {
    const section = summarySection(summary);
    expect(lines(section)).toEqual([
      "Left in categories from October 2026$20.00",
      "Assigned$50.00",
      "Activity-$80.00",
      "Available-$10.00",
      "Cash overspending$4.00",
      "Credit Overspending$6.00",
      "Underfunded$34.00",
      "Cost to Be Me$90.00",
      "Next month's Cost to Be Me$120.00",
    ]);
    expect(section.closest("dl")).toBeNull();
    const drawer = section.closest('[role="dialog"]')!;
    expect(drawer.querySelector("dl")!.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("hides both overspending lines at $0 and next month's line when it isn't higher", () => {
    const section = summarySection({ ...summary, cashOverspending: 0, creditOverspending: 0, nextMonthCostToBeMe: null });
    const labels = lines(section).map((line) => line?.replace(/-?\$[\d,.]+$/, ""));
    expect(labels).toEqual(["Left in categories from October 2026", "Assigned", "Activity", "Available", "Underfunded", "Cost to Be Me"]);
  });

  it("starts folded, like the Breakdown, so the drawer opens short", () => {
    const section = summarySection(summary);
    expect(section.open).toBe(false);
    const breakdownFold = section.closest('[role="dialog"]')!.querySelector('details[aria-label="Breakdown"]') as HTMLDetailsElement;
    expect(breakdownFold.open).toBe(false);
  });
});

describe("ReadyToAssignPill's Expected Income (#184)", () => {
  const base: MonthSummary = { ...emptySummary, costToBeMe: 90_000 };

  function expectedIncomeBlock(value: MonthSummary) {
    const drawer = openDrawer(render(breakdown({}), false, null, value));
    const section = drawer.querySelector('details[aria-label="Month summary"]') as HTMLDetailsElement;
    return { drawer, section };
  }

  const clean = (text: string | null | undefined) => text?.replace(/[⁦⁩]/g, "").replace(/\s+/g, " ").trim();

  afterEach(() => setExpectedIncome.mockClear());

  it("offers to set it, with no Surplus or Shortfall, when none is set", () => {
    const { section } = expectedIncomeBlock(base);
    const button = [...section.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Set"))!;
    expect(clean(button.textContent)).toBe("Set Expected Income");
    expect(section.textContent).not.toMatch(/Surplus|Shortfall/);
    // Not a table row: the summary's table keeps only the derived lines.
    expect([...section.querySelectorAll("tr")].some((row) => row.textContent?.includes("Expected Income"))).toBe(false);
  });

  it("shows a Surplus when Expected Income covers Cost to Be Me", () => {
    const { section } = expectedIncomeBlock({ ...base, expectedIncome: 100_000, expectedIncomeLeftOver: 10_000 });
    const edit = [...section.querySelectorAll("button")].find((b) => b.textContent?.includes("Edit Expected Income"));
    expect(clean(edit?.textContent)).toBe("Edit Expected Income, $100.00");
    expect(clean(section.textContent)).toContain("Surplus$10.00");
    expect(section.querySelector(".text-target-funded-fg")?.textContent).toContain("$10.00");
  });

  it("shows a Shortfall, as a positive amount, when Expected Income falls short", () => {
    const { section } = expectedIncomeBlock({ ...base, expectedIncome: 60_000, expectedIncomeLeftOver: -30_000 });
    expect(clean(section.textContent)).toContain("Shortfall$30.00");
    expect(section.querySelector(".text-target-overspent-fg")?.textContent).toContain("$30.00");
  });

  it("edits the figure for the viewed month and sends it to setExpectedIncome", async () => {
    const { section } = expectedIncomeBlock({ ...base, expectedIncome: 100_000, expectedIncomeLeftOver: 10_000 });
    const edit = [...section.querySelectorAll("button")].find((b) => b.textContent?.includes("Edit Expected Income"))!;
    act(() => edit.click());

    const form = section.querySelector('form[aria-label="Expected Income"]') as HTMLFormElement;
    const input = form.querySelector('input[name="amount"]') as HTMLInputElement;
    expect(input.value).toBe("100");

    await act(async () => {
      form.requestSubmit();
    });

    expect(setExpectedIncome).toHaveBeenCalledTimes(1);
    const sent = setExpectedIncome.mock.calls[0][0];
    expect(sent.get("month")).toBe("2026-11");
    expect(sent.get("amount")).toBe("100");
    expect(section.querySelector('form[aria-label="Expected Income"]')).toBeNull();
  });

  it("keeps the form open and says so when saving fails", async () => {
    setExpectedIncome.mockRejectedValueOnce(new Error("boom"));
    const { section } = expectedIncomeBlock(base);
    const set = [...section.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Set"))!;
    act(() => set.click());

    const form = section.querySelector('form[aria-label="Expected Income"]') as HTMLFormElement;
    expect((form.querySelector('input[name="amount"]') as HTMLInputElement).value).toBe("");
    await act(async () => {
      form.requestSubmit();
    });

    expect(section.querySelector('[role="alert"]')?.textContent).toBe("Couldn't save Expected Income. Try again.");
    expect(section.querySelector('form[aria-label="Expected Income"]')).not.toBeNull();
  });
});
