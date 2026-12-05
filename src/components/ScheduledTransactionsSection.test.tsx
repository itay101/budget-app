/**
 * @jest-environment jsdom
 *
 * The register's Scheduled section (#243). Rendered directly through
 * react-dom's client root + act, like AddFormPopover.test.tsx (no
 * @testing-library/react in this repo).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  ScheduledTransactionsSection,
  type ScheduleActions,
} from "@/components/ScheduledTransactionsSection";
import type { ScheduledRow } from "@/lib/scheduledView";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.restoreAllMocks();
});

const categoryGroups = [{ id: "g", name: "Bills", categories: [{ id: "fitness", name: "Fitness" }] }];

function row(overrides: Partial<ScheduledRow> = {}): ScheduledRow {
  return {
    id: "s-1",
    nextDate: "2026-12-10",
    frequency: "MONTHLY",
    payeeName: "Gym",
    categoryId: "fitness",
    memo: "Membership",
    amount: -30_000,
    accountName: "Checking",
    ownerAccountName: "Checking",
    mirrored: false,
    ...overrides,
  };
}

function actions(): ScheduleActions {
  return {
    updateScheduledTransaction: jest.fn().mockResolvedValue(undefined),
    skipScheduledTransaction: jest.fn().mockResolvedValue(undefined),
    enterScheduledTransactionNow: jest.fn().mockResolvedValue(undefined),
    deleteScheduledTransaction: jest.fn().mockResolvedValue(undefined),
  };
}

function render(rows: ScheduledRow[], acts: ScheduleActions, showAccount = false) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <ScheduledTransactionsSection
        rows={rows}
        categoryGroups={categoryGroups}
        payeeNames={["Gym"]}
        transferAccounts={[{ id: "savings", name: "Savings", onBudget: true }]}
        accountId="checking"
        showAccount={showAccount}
        currency="USD"
        actions={acts}
      />,
    );
  });
}

function button(label: string, scope: ParentNode = container): HTMLButtonElement {
  // A button's visible label, without its aria-hidden icon (whose text is
  // the Material Symbols ligature name, e.g. "check").
  const name = (b: HTMLButtonElement) =>
    b.getAttribute("aria-label") ??
    [...b.childNodes]
      .filter((n) => !(n instanceof HTMLElement && n.getAttribute("aria-hidden") === "true"))
      .map((n) => n.textContent)
      .join("")
      .trim();
  const match = [...scope.querySelectorAll("button")].find((b) => name(b) === label);
  if (!match) throw new Error(`No button "${label}"`);
  return match as HTMLButtonElement;
}

async function click(target: HTMLElement) {
  await act(async () => {
    target.click();
  });
}

function sentFields(action: unknown): Record<string, string> {
  const formData = (action as jest.Mock).mock.calls[0][0] as FormData;
  return Object.fromEntries([...formData.entries()].map(([k, v]) => [k, String(v)]));
}

describe("ScheduledTransactionsSection (#243)", () => {
  it("renders nothing without schedules", () => {
    render([], actions());
    expect(container.innerHTML).toBe("");
  });

  it("lists each schedule with its date, payee, category, frequency and amount", () => {
    render([row()], actions(), true);
    const item = container.querySelector('[data-testid="scheduled-row"]')!;
    expect(container.textContent).toContain("Scheduled (1)");
    for (const text of ["Dec 10, 2026", "Checking", "Gym", "Fitness", "Membership", "Monthly"]) {
      expect(item.textContent).toContain(text);
    }
    expect(item.textContent).toContain("-$30.00");
  });

  it("shows Uncategorized for an ordinary schedule and nothing for a Transfer", () => {
    render(
      [row({ id: "a", categoryId: "" }), row({ id: "b", categoryId: "", payeeName: "Transfer: Savings" })],
      actions(),
    );
    const [ordinary, transfer] = container.querySelectorAll('[data-testid="scheduled-row"]');
    expect(ordinary.textContent).toContain("Uncategorized");
    expect(transfer.textContent).not.toContain("Uncategorized");
  });

  it("enters a schedule now", async () => {
    const acts = actions();
    render([row()], acts);
    await click(button("Enter now"));
    expect(sentFields(acts.enterScheduledTransactionNow)).toEqual({ scheduleId: "s-1" });
  });

  it("asks before skipping a Once schedule, and does nothing when declined", async () => {
    const acts = actions();
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
    render([row({ frequency: "ONCE" })], acts);
    await click(button("Skip"));
    expect(confirm).toHaveBeenCalled();
    expect(acts.skipScheduledTransaction).not.toHaveBeenCalled();
  });

  it("skips a repeating schedule without asking", async () => {
    const acts = actions();
    const confirm = jest.spyOn(window, "confirm");
    render([row()], acts);
    await click(button("Skip"));
    expect(confirm).not.toHaveBeenCalled();
    expect(sentFields(acts.skipScheduledTransaction)).toEqual({ scheduleId: "s-1" });
  });

  it("deletes after confirming", async () => {
    const acts = actions();
    jest.spyOn(window, "confirm").mockReturnValue(true);
    render([row()], acts);
    await click(button("Delete scheduled transaction"));
    expect(sentFields(acts.deleteScheduledTransaction)).toEqual({ scheduleId: "s-1" });
  });

  it("shows an action's error on the row", async () => {
    const acts = actions();
    jest.mocked(acts.enterScheduledTransactionNow).mockRejectedValue(new Error("This scheduled transaction just changed."));
    render([row()], acts);
    await click(button("Enter now"));
    expect(container.textContent).toContain("This scheduled transaction just changed.");
  });

  it("can't edit a mirrored Transfer from its target account", () => {
    render([row({ mirrored: true, ownerAccountName: "Checking", payeeName: "Transfer: Checking" })], actions());
    const edit = button("Edit");
    expect(edit.disabled).toBe(true);
    expect(edit.title).toBe("Edit it from Checking");
  });

  it("edits the schedule and saves every field", async () => {
    const acts = actions();
    render([row()], acts);
    await click(button("Edit"));
    const editor = container.querySelector('[data-testid="scheduled-row-editor"]')!;
    expect(editor).not.toBeNull();
    expect((editor.querySelector('input[aria-label="Next date"]') as HTMLInputElement).value).toBe("2026-12-10");
    expect((editor.querySelector('select[aria-label="Repeat"]') as HTMLSelectElement).value).toBe("MONTHLY");

    await click(button("Save", editor));
    expect(sentFields(acts.updateScheduledTransaction)).toEqual({
      scheduleId: "s-1",
      date: "2026-12-10",
      frequency: "MONTHLY",
      payeeName: "Gym",
      categoryId: "fitness",
      memo: "Membership",
      amount: "-30",
    });
    expect(container.querySelector('[data-testid="scheduled-row-editor"]')).toBeNull();
  });

  it("closes the editor on Cancel without saving", async () => {
    const acts = actions();
    render([row()], acts);
    await click(button("Edit"));
    await click(button("Cancel"));
    expect(acts.updateScheduledTransaction).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="scheduled-row"]')).not.toBeNull();
  });
});
