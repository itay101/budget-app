/**
 * @jest-environment jsdom
 *
 * Covers #345: the Getting started checklist's optional statement step
 * links to the Statement Tool, offers to pick up a saved analysis, and
 * isn't counted in the checklist's progress. Rendered with a react-dom
 * client root + act, like MonthHeader.test.tsx; next/link is a plain <a>.
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { GettingStartedChecklist } from "@/components/GettingStartedChecklist";
import type { StatementStep } from "@/lib/gettingStarted";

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

function render(statement: StatementStep) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <GettingStartedChecklist
        budgetId="budget-1"
        steps={{ budget: true, account: false, assigned: false }}
        statement={statement}
        setup={{ name: "My budget", currency: "USD", locale: "en", summary: "In US dollars, with the app in English." }}
        options={{ currencies: [], locales: [] }}
        canChangeCurrency
        createAccount={jest.fn()}
        updateSetup={jest.fn()}
        hide={jest.fn()}
      />,
    );
  });
}

function statementLink() {
  return Array.from(container.querySelectorAll("a")).find((a) => a.getAttribute("href") === "/statements");
}

describe("GettingStartedChecklist's statement step", () => {
  it("links to the statement tool as an optional step after the account", () => {
    render("start");
    const items = Array.from(container.querySelectorAll("li")).map((li) => li.textContent ?? "");
    expect(items[1]).toContain("Add your first account");
    expect(items[2]).toContain("Get suggestions from your bank statement");
    expect(items[2]).toContain("Optional");
    expect(statementLink()?.textContent).toBe("Open the statement tool");
  });

  it("offers to pick up a saved analysis", () => {
    render("resume");
    expect(container.textContent).toContain("You have an analysis saved.");
    expect(statementLink()?.textContent).toBe("Pick up the analysis");
  });

  it("isn't counted in the checklist's progress", () => {
    render("start");
    expect(container.textContent).toContain("1 of 3 steps to a working budget");
  });
});
