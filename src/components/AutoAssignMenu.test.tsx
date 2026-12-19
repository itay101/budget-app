/**
 * @jest-environment jsdom
 *
 * Rendered the same way as MonthHeader.test.tsx (no @testing-library/react
 * in this repo).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AutoAssignMenu, autoAssignMessage, undoMessage, type AutoAssignT } from "@/components/AutoAssignMenu";
import { testTranslator } from "@/i18n/testTranslator";
import { Toast } from "@/components/Toast";
import type { AutoAssignCategory } from "@/lib/autoAssign";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const autoAssign = jest.fn((_formData: FormData) =>
  Promise.resolve({ applied: [{ categoryId: "rent", from: 0, to: 30_000 }], skipped: [] as string[] }),
);
const onDone = jest.fn();

const noHistory = { assigned: Array(12).fill(0), spent: Array(12).fill(0), firstAssigned: null, firstActive: null };
const categories: AutoAssignCategory[] = [
  { id: "rent", name: "Rent", groupId: "g", hidden: false, order: 0, assigned: 0, available: 0, needed: 30_000, due: null, overfunded: 0, history: noHistory },
  { id: "old", name: "Old", groupId: "g", hidden: true, order: 1, assigned: 0, available: -2_000, needed: 0, due: null, overfunded: 0, history: noHistory },
];

function render(limit: number, compact = false) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <AutoAssignMenu
        categories={categories}
        limit={limit}
        month="2026-11"
        currency="USD"
        autoAssign={autoAssign}
        onDone={onDone}
        compact={compact}
      />,
    ),
  );
}

function option(name: string) {
  return [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(name)) as HTMLButtonElement;
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AutoAssignMenu", () => {
  it("shows each option with what it would assign", () => {
    render(100_000);
    expect(option("Underfunded").textContent).toBe("Underfunded$32.00");
    expect(option("Underfunded").disabled).toBe(false);
  });

  it("disables options that add money when there's nothing to add, but not ones that free money", () => {
    render(0);
    expect(option("Underfunded").disabled).toBe(true);
    expect(option("Underfunded").title).toBe("No money to assign");
    // Reset Available isn't an option that adds money, so it's never off for
    // that reason; here lifting Old's −$2 would need money, so it has
    // nothing it can change.
    expect(option("Reset Available").title).toBe("Nothing to change");
  });

  it("in compact mode shows only the options that can run, the rest behind +N more", () => {
    render(100_000, true);
    const shown = () => [...container.querySelectorAll("button")].map((b) => b.textContent);
    const before = shown();
    expect(before).toContain("Underfunded$32.00");
    const more = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("+"))!;
    const hidden = Number(more.textContent!.match(/\d+/)![0]);
    expect(before).toHaveLength(9 - hidden);
    expect(more.getAttribute("aria-expanded")).toBe("false");

    act(() => more.click());
    expect(shown()).toHaveLength(9);
    const off = [...container.querySelectorAll("button")].filter((b) => b.disabled);
    expect(off).toHaveLength(hidden);
    for (const b of off) expect(["No money to assign", "Nothing to change"]).toContain(b.title);
    expect(shown()).toContain("Show fewer");
  });

  it("in compact mode says so when nothing can run", () => {
    render(0, true);
    expect(container.textContent).toContain("Nothing to auto-assign right now");
    expect(option("Underfunded")).toBeUndefined();
  });

  it("previews every change, then confirms the previewed rows", async () => {
    render(100_000);
    act(() => option("Underfunded").click());

    const rows = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows).toEqual(["Rent$0.00 → $30.00", "Old (hidden)$0.00 → $2.00"]);

    await act(async () => option("Confirm").click());
    const data = autoAssign.mock.calls[0][0];
    expect(data.get("option")).toBe("underfunded");
    expect(JSON.parse(String(data.get("rows")))).toEqual([
      { categoryId: "rent", from: 0, to: 30_000 },
      { categoryId: "old", from: 0, to: 2_000 },
    ]);
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ option: "underfunded", total: 30_000, skipped: 0 }),
    );
  });

  const t = testTranslator("budget.autoAssign") as unknown as AutoAssignT;

  it("phrases the toast for assigned, freed and skipped runs", () => {
    const run = { option: "underfunded" as const, month: "2026-11", applied: [{ categoryId: "a", from: 0, to: 1 }], skipped: 0, total: 40_000 };
    expect(autoAssignMessage(run, "USD", t)).toBe("Assigned $40.00 to 1 category");
    expect(autoAssignMessage({ ...run, total: -5_000, skipped: 2 }, "USD", t)).toBe(
      "Freed $5.00 from 1 category (2 changed since the preview, skipped)",
    );
  });

  it("phrases the note after an Undo", () => {
    expect(undoMessage(3, 0, t)).toBe("Undid 3 changes");
    expect(undoMessage(1, 2, t)).toBe("Undid 1 change; 2 changed since and left as is");
  });
});

describe("Toast", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function renderToast(props: Partial<Parameters<typeof Toast>[0]>) {
    const onClose = jest.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Toast message="Assigned $40.00 to 1 category" onClose={onClose} {...props} />));
    return onClose;
  }

  it("keeps a toast with an action (Undo) until it's used or dismissed", () => {
    const onAction = jest.fn();
    const onClose = renderToast({ actionLabel: "Undo", onAction });
    act(() => jest.advanceTimersByTime(60 * 60_000));
    expect(onClose).not.toHaveBeenCalled();

    act(() => (document.querySelector('[role="status"] button') as HTMLButtonElement).click());
    expect(onAction).toHaveBeenCalled();
  });

  it("hides a toast without an action after its duration", () => {
    const onClose = renderToast({ duration: 6_000 });
    act(() => jest.advanceTimersByTime(5_999));
    expect(onClose).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
