/**
 * @jest-environment jsdom
 *
 * Covers #335 / ADR 0027: a closed account's "Edit account" popover offers
 * Delete, behind typing the account's name; an open account doesn't.
 * Rendered like SidebarAccountRow.test.tsx (react-dom client root + act).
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

const push = jest.fn();
let pathname = "/budget";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => pathname,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  push.mockClear();
  pathname = "/budget";
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(
  account: { id: string; name: string; closed: boolean },
  deleteAccount: (formData: FormData) => Promise<void>,
) {
  container = document.createElement("ul");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <SidebarAccountRow
        account={{ type: "CHECKING", onBudget: true, typeLocked: true, ...account }}
        balance="₪35,655.47"
        balanceClassName="text-neutral-600"
        updateAccount={jest.fn(async () => {})}
        deleteAccount={deleteAccount}
      />,
    );
  });
}

function panel() {
  return document.body.querySelector<HTMLElement>('[role="dialog"]');
}

function openPopover() {
  act(() => container.querySelector<HTMLButtonElement>('button[title^="Edit "]')!.click());
}

function button(label: string) {
  return [...panel()!.querySelectorAll("button")].find((b) => b.textContent === label);
}

function type(input: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setValue.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function confirmInput() {
  return panel()!.querySelector<HTMLInputElement>('input[aria-label^="Type "]')!;
}

const poalim = { id: "acc-9", name: "Poalim", closed: true };

describe("SidebarAccountRow's Delete (#335)", () => {
  it("isn't offered on an open account", () => {
    render({ id: "acc-1", name: "Checking", closed: false }, jest.fn());
    openPopover();

    expect(button("Delete account")).toBeUndefined();
  });

  it("asks for the account's name before deleting, then deletes it and closes the popover", async () => {
    const deleteAccount = jest.fn(async () => {});
    render(poalim, deleteAccount);
    openPopover();

    act(() => button("Delete account")!.click());
    expect(panel()!.textContent).toContain("permanently deletes Poalim and all its transactions");
    expect(button("Delete account")!.disabled).toBe(true);

    type(confirmInput(), "Poali");
    expect(button("Delete account")!.disabled).toBe(true);
    type(confirmInput(), "Poalim");
    await act(async () => button("Delete account")!.click());

    const formData = (deleteAccount.mock.calls[0] as unknown[])[0] as FormData;
    expect(Object.fromEntries(formData.entries())).toEqual({ accountId: "acc-9" });
    expect(panel()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("leaves the account's own page once it's deleted", async () => {
    pathname = "/accounts/acc-9";
    render(poalim, jest.fn(async () => {}));
    openPopover();

    act(() => button("Delete account")!.click());
    type(confirmInput(), "Poalim");
    await act(async () => button("Delete account")!.click());

    expect(push).toHaveBeenCalledWith("/accounts/all");
  });

  it("keeps the popover open with the error when the delete is refused", async () => {
    render(
      poalim,
      jest.fn(async () => {
        throw new Error("Nope");
      }),
    );
    openPopover();

    act(() => button("Delete account")!.click());
    type(confirmInput(), "Poalim");
    await act(async () => button("Delete account")!.click());

    expect(panel()).not.toBeNull();
    expect(panel()!.textContent).toContain("Nope");
  });
});
