/**
 * @jest-environment jsdom
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DeleteCategoryDialog } from "@/components/DeleteCategoryDialog";
import type { DeleteCategoryPreview } from "@/lib/deleteCategory";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const deleteCategory = jest.fn((_formData: FormData) => Promise.resolve());
const getPreview = jest.fn(((_categoryId: string) =>
  Promise.resolve({
    categoryId: "food",
    name: "Food",
    transactionCount: 0,
    assignedMilliunits: 0,
    assignedMonthCount: 0,
  })) as (categoryId: string) => Promise<DeleteCategoryPreview>);
const onDeleted = jest.fn();

const groups = [
  {
    id: "bills",
    name: "Bills",
    categories: [
      { id: "food", name: "Food" },
      { id: "rent", name: "Rent" },
    ],
  },
  {
    id: "__hidden__",
    name: "Hidden",
    categories: [{ id: "old", name: "Old Stuff" }],
  },
];

function renderDialog() {
  act(() =>
    root.render(
      <DeleteCategoryDialog
        categoryId="food"
        categoryName="Food"
        currency="USD"
        replacementGroups={groups}
        getPreview={getPreview}
        deleteCategory={deleteCategory}
        onDeleted={onDeleted}
      />,
    ),
  );
}

beforeEach(() => {
  deleteCategory.mockClear();
  getPreview.mockReset();
  onDeleted.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  renderDialog();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function dialog() {
  return document.querySelector('[role="dialog"]') as HTMLElement | null;
}

async function openWith(preview: DeleteCategoryPreview) {
  getPreview.mockResolvedValue(preview);
  await act(async () => {
    container.querySelector('button[title="Delete category"]')!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
  });
}

describe("DeleteCategoryDialog", () => {
  it("explains Ready to Assign return when there are no transactions", async () => {
    await openWith({
      categoryId: "food",
      name: "Food",
      transactionCount: 0,
      assignedMilliunits: 40_000,
      assignedMonthCount: 1,
    });

    expect(dialog()?.textContent).toContain("Ready to Assign");
    expect(dialog()?.querySelector("#replacement-food")).toBeNull();

    await act(async () => {
      const confirm = [...dialog()!.querySelectorAll("button")].find(
        (b) => b.textContent === "Delete category",
      )!;
      confirm.click();
    });

    expect(deleteCategory).toHaveBeenCalledTimes(1);
    expect(deleteCategory.mock.calls[0][0].get("categoryId")).toBe("food");
    expect(deleteCategory.mock.calls[0][0].get("replacementCategoryId")).toBeNull();
    expect(onDeleted).toHaveBeenCalled();
  });

  it("requires a replacement when the category has transactions", async () => {
    await openWith({
      categoryId: "food",
      name: "Food",
      transactionCount: 2,
      assignedMilliunits: 0,
      assignedMonthCount: 0,
    });

    expect(dialog()?.textContent).toContain("Move 2 transactions");
    const confirm = [...dialog()!.querySelectorAll("button")].find(
      (b) => b.textContent === "Delete category",
    )!;
    expect(confirm.disabled).toBe(true);

    await act(async () => {
      const select = dialog()!.querySelector("#replacement-food") as HTMLSelectElement;
      select.value = "rent";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(confirm.disabled).toBe(false);

    await act(async () => {
      confirm.click();
    });

    expect(deleteCategory.mock.calls[0][0].get("replacementCategoryId")).toBe("rent");
  });
});
