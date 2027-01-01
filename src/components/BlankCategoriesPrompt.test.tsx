/**
 * @jest-environment jsdom
 *
 * Covers #371: a budget with no categories offers the template gallery,
 * without Start Blank, and picking a template seeds it through the
 * action and refreshes the page. Rendered like AddAccountPopover.test.tsx.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BlankCategoriesPrompt } from "@/components/BlankCategoriesPrompt";

const refresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  refresh.mockReset();
});

function render(apply: (formData: FormData) => Promise<void>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(<BlankCategoriesPrompt budgetId="b-1" applyBudgetTemplate={apply} />);
  });
}

const buttons = () => [...document.body.querySelectorAll("button")];
const button = (label: string) => buttons().find((b) => b.textContent?.includes(label))!;

describe("BlankCategoriesPrompt", () => {
  it("opens the gallery without Start Blank and seeds the picked template", async () => {
    const apply = jest.fn(async (_formData: FormData) => undefined);
    render(apply);
    expect(container.textContent).toContain("No categories yet");

    act(() => button("Choose from the gallery").click());
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(buttons().some((b) => b.textContent === "Start Blank")).toBe(false);

    const minimalist = [...document.body.querySelectorAll('[role="radio"]')].find((r) =>
      r.textContent?.startsWith("Minimalist"),
    ) as HTMLButtonElement;
    act(() => minimalist.click());
    await act(async () => button("Pick Minimalist").click());

    const sent = apply.mock.calls[0][0];
    expect(sent.get("budgetId")).toBe("b-1");
    expect(sent.get("template")).toBe("minimalist");
    expect(sent.get("locale")).toBe("en");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps the gallery open with the error when the budget already has categories", async () => {
    render(
      jest.fn(async () => {
        throw new Error("This budget already has categories.");
      }),
    );
    act(() => button("Choose from the gallery").click());
    await act(async () => button("Pick").click());
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("already has categories");
    expect(refresh).not.toHaveBeenCalled();
  });
});
