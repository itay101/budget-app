/**
 * @jest-environment jsdom
 *
 * Covers #345 and #370: the Getting started checklist's second step is
 * "Set up from your bank statement", which links to the Statement Tool,
 * offers to pick up a saved analysis and keeps adding an account by hand
 * as a way round. Rendered with a react-dom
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

function render(statement: StatementStep, account = false, hasAccount = account) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <GettingStartedChecklist
        budgetId="budget-1"
        steps={{ budget: true, account, assigned: false }}
        statement={statement}
        setup={{ name: "My budget", currency: "USD", locale: "en", summary: "In US dollars, with the app in English." }}
        options={{ currencies: [], locales: [] }}
        canChangeCurrency={!hasAccount}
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
  it("makes uploading the bank statement the step that adds the first account", () => {
    render("start");
    const items = Array.from(container.querySelectorAll("li")).map((li) => li.textContent ?? "");
    expect(items).toHaveLength(3);
    expect(items[1]).toContain("Set up from your bank statement");
    expect(items[1]).not.toContain("Optional");
    expect(statementLink()?.textContent).toBe("Upload bank statement");
  });

  it("keeps adding an account by hand as a way round", () => {
    render("start");
    const byHand = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Add account");
    expect(byHand).toBeDefined();
    act(() => byHand!.click());
    expect(container.querySelector('input[name="name"]')).not.toBeNull();
  });

  it("offers to pick up a saved analysis", () => {
    render("resume");
    expect(container.textContent).toContain("You have an analysis saved.");
    expect(statementLink()?.textContent).toBe("Pick up the analysis");
    // The statement path is under way: no adding an account by hand here.
    expect(Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Add account")).toBe(false);
  });

  it("asks to assign the money of the accounts opened while the analysis waits", () => {
    render("resume", false, true);
    expect(container.textContent).not.toContain("Once you add an account");
    expect(container.textContent).toContain("Pick up the analysis");
  });

  it("offers the statement tool under a done step when no analysis is saved", () => {
    render("start", true);
    expect(container.textContent).toContain("2 of 3 steps to a working budget");
    expect(statementLink()?.textContent).toBe("Suggest from my statement");
  });

  it("offers nothing more once the analysis's plan is applied", () => {
    render("applied", true);
    expect(statementLink()).toBeUndefined();
  });
});
