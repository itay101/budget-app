/**
 * @jest-environment jsdom
 *
 * Covers #297: each sidebar account has a pencil that opens an "Edit
 * account" popover, which renames, closes or reopens the account through
 * updateAccount. Rendered like AddAccountPopover.test.tsx (react-dom
 * client root + act, no @testing-library/react).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SidebarAccountRow } from "@/components/SidebarAccountRow";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(
  account: { id: string; name: string; closed: boolean },
  updateAccount: (formData: FormData) => Promise<void>,
) {
  container = document.createElement("ul");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <SidebarAccountRow
        account={account}
        balance="$1,315.01"
        balanceClassName="text-neutral-600"
        updateAccount={updateAccount}
      />,
    );
  });
}

function pencil() {
  return container.querySelector<HTMLButtonElement>('button[title^="Edit "]')!;
}

function panel() {
  return document.body.querySelector<HTMLElement>('[role="dialog"]');
}

function sent(updateAccount: jest.Mock) {
  const formData = (updateAccount.mock.calls[0] as unknown[])[0] as FormData;
  return Object.fromEntries(formData.entries());
}

describe("SidebarAccountRow", () => {
  it("links to the account and labels its pencil with the account's name", () => {
    render({ id: "acc-1", name: "Checking", closed: false }, jest.fn());

    expect(container.querySelector("a")!.getAttribute("href")).toBe("/accounts/acc-1");
    expect(pencil().title).toBe("Edit Checking");
    expect(panel()).toBeNull();
  });

  it("renames the account and closes the popover", async () => {
    const updateAccount = jest.fn(async () => {});
    render({ id: "acc-1", name: "Checking", closed: false }, updateAccount);

    act(() => pencil().click());
    const input = panel()!.querySelector<HTMLInputElement>('input[name="name"]')!;
    expect(input.value).toBe("Checking");

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, "  Everyday  ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      panel()!.querySelector("form")!.requestSubmit();
    });

    expect(sent(updateAccount)).toEqual({ accountId: "acc-1", name: "Everyday" });
    expect(panel()).toBeNull();
  });

  it("closes an open account", async () => {
    const updateAccount = jest.fn(async () => {});
    render({ id: "acc-1", name: "Checking", closed: false }, updateAccount);

    act(() => pencil().click());
    const close = [...panel()!.querySelectorAll("button")].find(
      (b) => b.textContent === "Close account",
    )!;
    await act(async () => close.click());

    expect(sent(updateAccount)).toEqual({ accountId: "acc-1", closed: "true" });
  });

  it("reopens a closed account", async () => {
    const updateAccount = jest.fn(async () => {});
    render({ id: "acc-2", name: "Old card", closed: true }, updateAccount);

    act(() => pencil().click());
    const reopen = [...panel()!.querySelectorAll("button")].find(
      (b) => b.textContent === "Reopen account",
    )!;
    await act(async () => reopen.click());

    expect(sent(updateAccount)).toEqual({ accountId: "acc-2", closed: "false" });
  });

  it("keeps the popover open with the error when the update fails", async () => {
    const updateAccount = jest.fn(async () => {
      throw new Error("Nope");
    });
    render({ id: "acc-1", name: "Checking", closed: false }, updateAccount);

    act(() => pencil().click());
    const close = [...panel()!.querySelectorAll("button")].find(
      (b) => b.textContent === "Close account",
    )!;
    await act(async () => close.click());

    expect(panel()).not.toBeNull();
    expect(panel()!.textContent).toContain("Nope");
  });
});
