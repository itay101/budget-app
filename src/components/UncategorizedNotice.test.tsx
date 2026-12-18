/**
 * @jest-environment jsdom
 *
 * The Uncategorized notice (#225, #292), rendered the same way as
 * MonthHeader.test.tsx. next/link is swapped for a plain anchor.
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { UncategorizedNotice } from "@/components/UncategorizedNotice";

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

const HREF = "/accounts/all?category=__uncategorized__&from=2026-11-01&to=2026-11-30";

/** The text without the isolates that keep amounts left to right. */
function text(): string {
  return (container.textContent ?? "").replace(/[\u2066-\u2069]/g, "");
}

function section(): HTMLElement | null {
  return container.querySelector("section");
}

describe("UncategorizedNotice", () => {
  it("renders nothing when the month has no row", () => {
    render(<UncategorizedNotice row={null} month="2026-11" currency="USD" />);
    expect(section()).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("shows cash overspending in red and links to the month's uncategorized list", () => {
    render(
      <UncategorizedNotice
        row={{ activity: -19_750, available: -19_750, count: 2, cashOverspending: 19_750, creditOverspending: 0 }}
        month="2026-11"
        currency="USD"
      />,
    );

    expect(section()?.getAttribute("aria-label")).toBe("Uncategorized");
    expect(section()?.className).toContain("bg-target-overspent-bg");
    const links = [...container.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Categorize", HREF]]);
    expect(text()).toContain("2 need a category");
    expect(text()).toContain("$19.75 spent with no category");
    expect(container.querySelector("input, button")).toBeNull();
  });

  it("shows a positive balance in amber, and 'needs' for one transaction", () => {
    render(
      <UncategorizedNotice
        row={{ activity: 0, available: 30_000, count: 1, cashOverspending: 0, creditOverspending: 0 }}
        month="2026-11"
        currency="USD"
      />,
    );

    expect(section()?.className).toContain("bg-target-underfunded-bg");
    expect(text()).toContain("1 needs a category");
    expect(text()).toContain("$30.00 is waiting to be sorted");
  });

  it("links to every uncategorized transaction when the money came from earlier months", () => {
    render(
      <UncategorizedNotice
        row={{ activity: 0, available: 30_000, count: 0, cashOverspending: 0, creditOverspending: 0 }}
        month="2026-11"
        currency="USD"
      />,
    );

    expect(text()).not.toContain("need");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/accounts/all?category=__uncategorized__");
  });
});
