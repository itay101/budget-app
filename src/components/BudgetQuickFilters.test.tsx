/**
 * @jest-environment jsdom
 *
 * The quick filters (#171), rendered the same way as
 * MonthHeader.test.tsx, with next/link swapped for a plain anchor.
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QuickFilterBar } from "@/components/BudgetQuickFilters";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(node: ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(node);
  });
}

const text = () => container.textContent?.replace(/[⁦⁩]/g, "");

describe("QuickFilterBar", () => {
  it("links each filter with its count and marks the active one", () => {
    render(
      <QuickFilterBar
        counts={{ all: 8, snoozed: 1, underfunded: 5, overfunded: 2, available: 6 }}
        month="2026-10"
        filter="overfunded"
      />,
    );
    const links = [...container.querySelectorAll("a")];
    expect(links.map((a) => a.textContent)).toEqual(["All8", "Snoozed1", "Underfunded5", "Overfunded2", "Money Available6"]);
    expect(links[0].getAttribute("href")).toBe("/budget?month=2026-10");
    expect(links[4].getAttribute("href")).toBe("/budget?month=2026-10&filter=available");
    expect(links.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual(["Overfunded2"]);
  });
});
