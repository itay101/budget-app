/**
 * @jest-environment jsdom
 *
 * SidebarAccountGroup (#410): the group title, its total and a chevron that
 * folds the accounts away.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SidebarAccountGroup } from "@/components/SidebarAccountGroup";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("shows the title and total, and folds the accounts from its chevron", () => {
  act(() =>
    root.render(
      <SidebarAccountGroup group="cash" label="Cash" total="$1,500.00" totalClassName="">
        <li>Checking</li>
      </SidebarAccountGroup>,
    ),
  );
  const section = container.querySelector('section[aria-label="Cash"]')!;
  expect(section.textContent).toContain("$1,500.00");
  expect(section.textContent).toContain("Checking");

  const button = section.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("Collapse Cash");
  act(() => button.click());
  expect(section.textContent).not.toContain("Checking");
  expect(section.textContent).toContain("$1,500.00");
  expect(button.getAttribute("aria-label")).toBe("Expand Cash");
});

it("folds the Closed group, which shows no total (#422)", () => {
  act(() =>
    root.render(
      <SidebarAccountGroup group="closed" label="Closed">
        <li>Old savings</li>
      </SidebarAccountGroup>,
    ),
  );
  const section = container.querySelector('section[aria-label="Closed"]')!;
  expect(section.querySelector('[dir="ltr"]')).toBeNull();
  const button = section.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("Collapse Closed");
  act(() => button.click());
  expect(section.textContent).not.toContain("Old savings");
});
