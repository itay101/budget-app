/**
 * @jest-environment jsdom
 *
 * Rendered the same way as MoveMoneyPopover.test.tsx (no
 * @testing-library/react in this repo): the dialog is portaled to
 * document.body.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DeleteCategoryDialog } from "@/components/DeleteCategoryDialog";
import type { CategoryDeleteInfo } from "@/lib/categoryMerge";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const deleteCategory = jest.fn((_formData: FormData) => Promise.resolve());
const onClose = jest.fn();
const onDeleted = jest.fn();

const replacementOptions = [
  { id: "g-bills", name: "Bills", categories: [{ id: "old", name: "Old" }, { id: "rent", name: "Rent" }] },
  { id: "hidden", name: "Hidden", categories: [{ id: "archive", name: "Archive" }] },
];

function render(info: CategoryDeleteInfo) {
  act(() =>
    root.render(
      <DeleteCategoryDialog
        category={{ id: "old", name: "Old" }}
        info={info}
        currency="USD"
        replacementOptions={replacementOptions}
        deleteCategory={deleteCategory}
        onClose={onClose}
        onDeleted={onDeleted}
      />,
    ),
  );
}

const dialog = () => document.body.querySelector<HTMLFormElement>('[role="dialog"]')!;
const select = () => dialog().querySelector("select");
const submit = () => dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!;

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("DeleteCategoryDialog (ADR 0012)", () => {
  it("without transactions, says what returns to Ready to Assign and shows no picker", async () => {
    render({ transactionCount: 0, assignedTotal: 120_000, monthCount: 3 });

    // The amount sits in a left-to-right isolate (formatMilliunitsLtr).
    expect(dialog().textContent).toContain("\u2066$120.00\u2069 from 3 months returns to Ready to Assign");
    expect(select()).toBeNull();

    await act(async () => submit().click());
    expect(deleteCategory).toHaveBeenCalledTimes(1);
    const formData = deleteCategory.mock.calls[0][0];
    expect(formData.get("categoryId")).toBe("old");
    expect(formData.has("replacementCategoryId")).toBe(false);
    expect(onDeleted).toHaveBeenCalled();
  });

  it("with transactions, requires a replacement grouped like the budget page", async () => {
    render({ transactionCount: 2, assignedTotal: 50_000, monthCount: 1 });

    expect(dialog().textContent).toContain("Move 2 transactions and assignments to…");
    const groups = [...select()!.querySelectorAll("optgroup")].map((g) => [
      g.label,
      [...g.querySelectorAll("option")].map((o) => o.textContent),
    ]);
    // The category being deleted isn't offered; hidden ones sit under Hidden.
    expect(groups).toEqual([
      ["Bills", ["Rent"]],
      ["Hidden", ["Archive"]],
    ]);
    expect(submit().disabled).toBe(true);

    act(() => {
      const el = select()!;
      const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
      setValue.call(el, "archive");
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(submit().disabled).toBe(false);

    await act(async () => submit().click());
    expect(deleteCategory.mock.calls[0][0].get("replacementCategoryId")).toBe("archive");
  });

  it("shows the server's refusal and stays open", async () => {
    deleteCategory.mockRejectedValueOnce(new Error("This category has transactions. Pick a category to move them to."));
    render({ transactionCount: 0, assignedTotal: 0, monthCount: 0 });

    await act(async () => submit().click());
    expect(dialog().textContent).toContain("Pick a category to move them to.");
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
