/**
 * @jest-environment jsdom
 *
 * ADR 0053: the loan page's payoff simulator.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LoanPayoffSimulator } from "@/components/LoanPayoffSimulator";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(minimumPayment = 1_800_000) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <LoanPayoffSimulator
        owed={250_000_000}
        interestRate={4250}
        minimumPayment={minimumPayment}
        escrow={300_000}
        currency="USD"
      />,
    );
  });
}

const text = () => container.textContent?.replace(/[⁦⁩]/g, "") ?? "";

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("LoanPayoffSimulator", () => {
  it("shows the payoff and interest at the monthly payment, and what an extra payment saves", () => {
    render();
    expect(text()).toContain("Paid off in 253 months");
    expect(text()).toContain("Interest until then: $128,574.56");

    type(container.querySelector<HTMLInputElement>('input[name="simExtra"]')!, "10000");
    expect(text()).toContain("The extra payment saves $13,771.44 in interest and 16 months");
  });

  it("says when the payment never pays the loan off", () => {
    render(1_000_000);
    expect(text()).toContain("never paid off");
  });
});
