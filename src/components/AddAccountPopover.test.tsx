/**
 * @jest-environment jsdom
 *
 * Covers #195: after "+ Add account" creates an account, the popover
 * navigates to that account's page; a failed create stays put with the
 * error. Rendered the same way as AddFormPopover.test.tsx (react-dom
 * client root + act, no @testing-library/react).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AddAccountPopover } from "@/components/AddAccountPopover";

const push = jest.fn();
const refresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(createAccount: (formData: FormData) => Promise<{ id: string }>, stayOnPage = false) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(<AddAccountPopover createAccount={createAccount} currency="USD" stayOnPage={stayOnPage} />);
  });
}

async function openAndSubmit(name: string) {
  const trigger = [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Add account"),
  )!;
  act(() => trigger.click());
  const form = document.body.querySelector("form")!;
  form.querySelector<HTMLInputElement>('input[name="name"]')!.value = name;
  await act(async () => {
    form.requestSubmit();
  });
}

describe("AddAccountPopover", () => {
  it("navigates to the new account's page once it's created", async () => {
    const createAccount = jest.fn(async () => ({ id: "acc-42" }));
    render(createAccount);

    await openAndSubmit("Checking");

    expect(createAccount).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/accounts/acc-42");
    expect(document.body.querySelector("form")).toBeNull();
  });

  it("refreshes the page it's on instead, for the budget page's first account prompt (#369)", async () => {
    render(jest.fn(async () => ({ id: "acc-42" })), true);

    await openAndSubmit("Checking");

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it("stays put and shows the error when creating fails", async () => {
    render(
      jest.fn(async () => {
        throw new Error("Account name is required");
      }),
    );

    await openAndSubmit("Checking");

    expect(push).not.toHaveBeenCalled();
    expect(document.body.querySelector("form")!.textContent).toContain(
      "Account name is required",
    );
  });
});

describe("AddAccountPopover: YNAB's account types (ADR 0050)", () => {
  function open() {
    render(jest.fn());
    const trigger = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Add account"))!;
    act(() => trigger.click());
    return document.body.querySelector("form")!;
  }

  function pick(form: HTMLFormElement, type: string) {
    const select = form.querySelector<HTMLSelectElement>('select[name="type"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
      setter.call(select, type);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  it("groups the types under Cash, Credit, Loans and Tracking", () => {
    const form = open();
    const groups = [...form.querySelectorAll("optgroup")].map((g) => g.label);
    expect(groups).toEqual(["Cash", "Credit", "Loans", "Tracking"]);
    const tracking = [...form.querySelectorAll('optgroup[label="Tracking"] option')].map((o) => o.textContent);
    expect(tracking).toEqual(["Asset", "Liability"]);
  });

  it("asks a loan for its rate, payment and paired category, and only a mortgage for escrow", () => {
    const form = open();
    expect(form.querySelector('input[name="interestRate"]')).toBeNull();

    pick(form, "AUTO_LOAN");
    expect(form.textContent).toContain("Amount owed");
    expect(form.querySelector('input[name="interestRate"]')).not.toBeNull();
    expect(form.querySelector('input[name="minimumPayment"]')).not.toBeNull();
    expect(form.querySelector<HTMLInputElement>('input[name="pairCategory"]')!.checked).toBe(true);
    expect(form.querySelector('input[name="escrow"]')).toBeNull();

    pick(form, "MORTGAGE");
    expect(form.querySelector('input[name="escrow"]')).not.toBeNull();
  });
});
