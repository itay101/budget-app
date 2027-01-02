/**
 * @jest-environment jsdom
 *
 * MoneyInput (#402): away from the keyboard it shows the amount the app's
 * way, "₪9,425.09"; focused, the plain number to edit.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MoneyInput } from "@/components/MoneyInput";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const overlay = () => container.querySelector('[aria-hidden="true"]')?.textContent ?? null;

it("shows a grouped amount with the symbol on the left until focused", () => {
  act(() => root.render(<MoneyInput currency="ILS" name="amount" defaultValue="9425.09" />));
  const input = container.querySelector("input")!;
  expect(input.type).toBe("number");
  expect(input.value).toBe("9425.09");
  expect(overlay()).toBe("₪9,425.09");

  act(() => input.focus());
  expect(overlay()).toBeNull();
  expect(container.querySelector(".money-symbol")!.textContent).toBe("₪");

  act(() => input.blur());
  expect(overlay()).toBe("₪9,425.09");
});

it("shows only the symbol when empty", () => {
  act(() => root.render(<MoneyInput currency="USD" value="" onChange={() => {}} />));
  expect(overlay()).toBeNull();
  expect(container.querySelector(".money-empty .money-symbol")!.textContent).toBe("$");
});

it("follows a controlled value", () => {
  act(() => root.render(<MoneyInput currency="USD" value="1500" onChange={() => {}} />));
  expect(overlay()).toBe("$1,500.00");
  act(() => root.render(<MoneyInput currency="USD" value="-40" onChange={() => {}} />));
  expect(overlay()).toBe("-$40.00");
});

it("follows a default that changes after it was saved elsewhere", () => {
  act(() => root.render(<MoneyInput currency="USD" name="amount" defaultValue={40} />));
  act(() => root.render(<MoneyInput currency="USD" name="amount" defaultValue={55} />));
  expect(container.querySelector("input")!.value).toBe("55");
  expect(overlay()).toBe("$55.00");
});

it("keeps a typed amount when the default changes", () => {
  act(() => root.render(<MoneyInput currency="USD" name="amount" defaultValue={40} />));
  const input = container.querySelector("input")!;
  act(() => {
    input.value = "70";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => root.render(<MoneyInput currency="USD" name="amount" defaultValue={55} />));
  expect(input.value).toBe("70");
  expect(overlay()).toBe("$70.00");
});
