/**
 * @jest-environment jsdom
 *
 * Rendered like DeleteCategoryDialog.test.tsx (no @testing-library/react
 * in this repo): the picker panel is portaled to document.body.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BulkFlagButton, FlagMark, TransactionFlagButton } from "@/components/FlagPicker";
import { TransactionFlagsProvider } from "@/components/TransactionFlags";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const setTransactionFlag = jest.fn((_formData: FormData) => Promise.resolve());
const setTransactionsFlag = jest.fn((_formData: FormData) => Promise.resolve());
const setFlagName = jest.fn((_formData: FormData) => Promise.resolve());
const onDone = jest.fn();

function render(children: React.ReactNode, withProvider = true) {
  act(() =>
    root.render(
      withProvider ? (
        <TransactionFlagsProvider
          flagNames={{ RED: "Reimburse" }}
          setTransactionFlag={setTransactionFlag}
          setTransactionsFlag={setTransactionsFlag}
          setFlagName={setFlagName}
        >
          {children}
        </TransactionFlagsProvider>
      ) : (
        children
      ),
    ),
  );
}

const panel = () => document.body.querySelector<HTMLDivElement>('[role="dialog"][aria-label="Flag"]');
const option = (text: string) =>
  [...panel()!.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("TransactionFlagButton (#245)", () => {
  it("labels an unflagged row 'Add flag' and a flagged one with the color's name", () => {
    render(
      <>
        <TransactionFlagButton transactionId="t-1" flag={null} />
        <TransactionFlagButton transactionId="t-2" flag="RED" />
        <TransactionFlagButton transactionId="t-3" flag="BLUE" />
      </>,
    );

    const labels = [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Add flag", "Flag: Reimburse", "Flag: Blue"]);
  });

  it("lists No flag and the six colors under their names, then sets the chosen one", async () => {
    render(<TransactionFlagButton transactionId="t-1" flag={null} />);
    act(() => container.querySelector("button")!.click());

    // Icon glyphs are Material Symbols ligatures, so their names show up in
    // textContent ("flag", "block", and "check" on the current choice).
    const texts = [...panel()!.querySelectorAll("button")].map((b) => b.textContent);
    expect(texts.slice(0, 7).map((t) => t?.replace(/^(flag|block)/, "").replace(/check$/, ""))).toEqual([
      "No flag",
      "Reimburse",
      "Orange",
      "Yellow",
      "Green",
      "Blue",
      "Purple",
    ]);

    await act(async () => option("Green").click());

    const formData = setTransactionFlag.mock.calls[0][0];
    expect(formData.get("transactionId")).toBe("t-1");
    expect(formData.get("flag")).toBe("GREEN");
    expect(panel()).toBeNull();
  });

  it("clears the flag with No flag", async () => {
    render(<TransactionFlagButton transactionId="t-1" flag="RED" />);
    act(() => container.querySelector("button")!.click());

    await act(async () => option("No flag").click());

    expect(setTransactionFlag.mock.calls[0][0].get("flag")).toBe("");
  });

  it("keeps the picker open and shows the error when flagging fails", async () => {
    setTransactionFlag.mockRejectedValueOnce(new Error("Transaction not found"));
    render(<TransactionFlagButton transactionId="t-1" flag={null} />);
    act(() => container.querySelector("button")!.click());

    await act(async () => option("Blue").click());

    expect(panel()!.textContent).toContain("Transaction not found");
  });

  it("saves a renamed color from Edit names", async () => {
    render(<TransactionFlagButton transactionId="t-1" flag={null} />);
    act(() => container.querySelector("button")!.click());
    act(() => option("Edit names").click());

    const input = panel()!.querySelector<HTMLInputElement>('input[aria-label="Name for Blue flag"]')!;
    input.value = "Disputed";
    await act(async () => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

    const formData = setFlagName.mock.calls[0][0];
    expect(formData.get("color")).toBe("BLUE");
    expect(formData.get("name")).toBe("Disputed");
  });

  it("doesn't save a name that didn't change", async () => {
    render(<TransactionFlagButton transactionId="t-1" flag={null} />);
    act(() => container.querySelector("button")!.click());
    act(() => option("Edit names").click());

    const input = panel()!.querySelector<HTMLInputElement>('input[aria-label="Name for Red flag"]')!;
    expect(input.value).toBe("Reimburse");
    await act(async () => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

    expect(setFlagName).not.toHaveBeenCalled();
  });

  it("renders nothing outside a TransactionFlagsProvider", () => {
    render(
      <>
        <TransactionFlagButton transactionId="t-1" flag="RED" />
        <FlagMark flag="RED" />
      </>,
      false,
    );

    expect(container.innerHTML).toBe("");
  });
});

describe("BulkFlagButton (#245)", () => {
  it("flags every selected row, then reports done", async () => {
    render(<BulkFlagButton transactionIds={["t-1", "t-2"]} onDone={onDone} />);
    act(() => container.querySelector("button")!.click());

    await act(async () => option("Purple").click());

    const formData = setTransactionsFlag.mock.calls[0][0];
    expect(JSON.parse(String(formData.get("transactionIds")))).toEqual(["t-1", "t-2"]);
    expect(formData.get("flag")).toBe("PURPLE");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("marks no option as current, since the selected rows may differ", () => {
    render(<BulkFlagButton transactionIds={["t-1"]} onDone={onDone} />);
    act(() => container.querySelector("button")!.click());

    expect(panel()!.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });
});

describe("FlagMark (#245)", () => {
  it("shows a set flag under its name and nothing for no flag", () => {
    render(
      <>
        <FlagMark flag="RED" />
        <FlagMark flag={null} />
      </>,
    );

    const marks = container.querySelectorAll('[role="img"]');
    expect(marks).toHaveLength(1);
    expect(marks[0].getAttribute("aria-label")).toBe("Flag: Reimburse");
  });
});
