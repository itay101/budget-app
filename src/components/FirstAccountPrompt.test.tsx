/**
 * @jest-environment jsdom
 *
 * Covers #369 and the owner's Jan 1 ask: the empty budget's first-account
 * prompt offers the bank statement wizard as well as adding an account by
 * hand. Rendered like AddAccountPopover.test.tsx; next/link is a plain <a>.
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FirstAccountPrompt } from "@/components/FirstAccountPrompt";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("offers setting up from a bank statement and adding an account by hand", () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(<FirstAccountPrompt createAccount={jest.fn()} currency="ILS" />);
  });
  const link = container.querySelector("a");
  expect(link?.getAttribute("href")).toBe("/statements");
  expect(link?.textContent).toBe("Set up from a bank statement");
  expect([...container.querySelectorAll("button")].some((b) => b.textContent?.includes("Add account"))).toBe(true);
});
