/**
 * @jest-environment jsdom
 *
 * The Statement Tool's flow (#342): a file goes through the mapping step
 * to the cards it paid, and opening them sends only the ticked, named
 * cards. Rendered like the other component tests (react-dom client root +
 * act). The file itself is mocked: made-up rows only, never a real
 * statement (#336).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StatementTool } from "@/components/statements/StatementTool";

const readImportFile = jest.fn();
jest.mock("@/lib/spreadsheet", () => ({
  ...jest.requireActual("@/lib/spreadsheet"),
  readImportFile: (file: File) => readImportFile(file),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TABLE = [
  ["Date", "Description", "Memo", "Amount"],
  ["2026-06-02", "ISRACARD", "card 1234", "-1500.00"],
  ["2026-06-15", "Salary", "", "12000.00"],
  ["2026-07-02", "ISRACARD", "card 1234", "-1800.00"],
  ["2026-08-02", "ISRACARD", "card 1234", "-1200.00"],
];

let container: HTMLDivElement;
let root: Root;
const detect = jest.fn();
const open = jest.fn();

beforeEach(() => {
  readImportFile.mockReset().mockResolvedValue(TABLE);
  detect.mockReset().mockResolvedValue(null);
  open.mockReset().mockResolvedValue({ opened: [{ id: "acc-1", name: "Isracard 1234" }], skipped: [] });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render({ columnDetection = false, accountNames = [] as string[] } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <StatementTool
        budgetId="b-1"
        currency="USD"
        locale="en"
        accountNames={accountNames}
        columnDetection={columnDetection}
        detectStatementColumns={detect}
        openStatementCards={open}
      />,
    );
  });
}

async function chooseFile(name = "statement.csv") {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [new File(["x"], name, { type: "text/csv" })], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function button(label: string): HTMLButtonElement {
  return [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("StatementTool", () => {
  it("finds the card the statement paid and opens it with what it owes", async () => {
    render();
    await chooseFile();
    expect(container.textContent).toContain("Match statement.csv's columns");

    act(() => button("Find my cards").click());
    expect(container.textContent).toContain("Read 4 transactions from Jun 2026 to Aug 2026.");
    expect(container.textContent).toContain("That's 3 months; 6 give better suggestions.");
    const cards = container.querySelectorAll('[data-testid="statement-card"]');
    expect(cards).toHaveLength(1);
    expect(cards[0].querySelector<HTMLInputElement>('input[aria-label="Card name"]')!.value).toBe("Isracard 1234");
    expect(cards[0].textContent).toContain("3 charges, about $1,500.00 a month");

    type(cards[0].querySelector<HTMLInputElement>('input[type="number"]')!, "900");
    await act(async () => button("Open 1 card").click());

    const sent = open.mock.calls[0][0] as FormData;
    expect(sent.get("budgetId")).toBe("b-1");
    expect(JSON.parse(String(sent.get("cards")))).toEqual([{ name: "Isracard 1234", owed: 900 }]);
    expect(container.textContent).toContain("1 card is open.");
    expect(container.querySelector('a[href="/accounts/acc-1"]')).not.toBeNull();
  });

  it("offers a card the Budget already has as already open, and lets the user add one", async () => {
    render({ accountNames: ["isracard 1234"] });
    await chooseFile();
    act(() => button("Find my cards").click());

    expect(container.textContent).toContain("Already open in this budget.");
    expect(button("Open cards").disabled).toBe(true);

    act(() => button("Add a card").click());
    const added = container.querySelectorAll('[data-testid="statement-card"]')[1];
    type(added.querySelector<HTMLInputElement>('input[aria-label="Card name"]')!, "Max 5555");
    expect(button("Open 1 card").disabled).toBe(false);
  });

  it("says when column detection didn't work, and still lets the user map", async () => {
    render({ columnDetection: true });
    await chooseFile();
    expect(detect).toHaveBeenCalledWith({ budgetId: "b-1", sample: expect.any(Array) });
    expect(container.textContent).toContain("The columns couldn't be detected automatically");
  });

  it("shows a file it can't read, without leaving the upload step", async () => {
    readImportFile.mockRejectedValue(new Error("broken"));
    render();
    await chooseFile();
    expect(container.textContent).toContain("That file couldn't be read.");
    expect(container.querySelector('input[type="file"]')).not.toBeNull();
  });
});
