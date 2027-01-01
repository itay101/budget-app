/**
 * @jest-environment jsdom
 *
 * useCollapsed + CollapseToggle (#409): a group folds on a click, and the
 * choice survives a remount, as it would a page reload.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CollapseToggle } from "@/components/CollapseToggle";
import { useCollapsed } from "@/components/useCollapsed";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Group({ id }: { id: string }) {
  const [collapsed, toggle] = useCollapsed("categoryGroups", id);
  return (
    <section>
      <CollapseToggle collapsed={collapsed} onToggle={toggle} label={collapsed ? "Expand" : "Collapse"} />
      {!collapsed && <p>rows</p>}
    </section>
  );
}

let container: HTMLDivElement;
let root: Root;

function mount(id: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Group id={id} />));
}

function unmount() {
  act(() => root.unmount());
  container.remove();
}

beforeEach(() => window.localStorage.clear());

it("folds a group on click and keeps it folded after a remount", () => {
  mount("bills");
  const button = () => container.querySelector("button")!;
  expect(button().getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("rows");

  act(() => button().click());
  expect(button().getAttribute("aria-expanded")).toBe("false");
  expect(button().getAttribute("aria-label")).toBe("Expand");
  expect(container.textContent).not.toContain("rows");
  unmount();

  mount("bills");
  expect(container.textContent).not.toContain("rows");
  act(() => button().click());
  expect(container.textContent).toContain("rows");
  unmount();
});

it("keeps each group's fold apart", () => {
  mount("bills");
  act(() => container.querySelector("button")!.click());
  unmount();
  mount("fun");
  expect(container.textContent).toContain("rows");
  unmount();
});
