/**
 * @jest-environment jsdom
 *
 * The Statement Tool's flow (#342, #343): a file goes through the mapping
 * step to the cards it paid, opening them sends only the ticked, named
 * cards, the spending step sorts payees with only their names sent, and the
 * suggested plan sends only the kept names and targets (#344). Rendered like the other component tests (react-dom client root +
 * act). The file itself is mocked: made-up rows only, never a real
 * statement (#336).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StatementTool } from "@/components/statements/StatementTool";
import type { SavedAnalysis } from "@/lib/statementAnalysis";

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

// A made-up card statement: purchases as plain positive numbers, a refund negative.
const CARD_TABLE = [
  ["Date", "Merchant", "Amount"],
  ["2026-06-05", "Shufersal", "300.00"],
  ["2026-07-05", "Shufersal", "450.00"],
  ["2026-07-09", "Netflix", "50.00"],
  ["2026-07-20", "Shufersal", "-60.00"],
];

let container: HTMLDivElement;
let root: Root;
const detect = jest.fn();
const open = jest.fn();
const sortPayees = jest.fn();
const applyPlan = jest.fn();
const saveAnalysis = jest.fn();
const clearAnalysis = jest.fn();

beforeEach(() => {
  readImportFile.mockReset().mockResolvedValue(TABLE);
  detect.mockReset().mockResolvedValue(null);
  open.mockReset().mockResolvedValue({ opened: [{ id: "acc-1", name: "Isracard 1234" }], skipped: [] });
  sortPayees.mockReset().mockResolvedValue(null);
  applyPlan.mockReset().mockResolvedValue({ categoriesAdded: 2, targetsSet: 2, targetsKept: 0 });
  saveAnalysis.mockReset().mockResolvedValue(undefined);
  clearAnalysis.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render({
  columnDetection = false,
  // An account of another name: the bank account row starts unticked, as on
  // a Budget that's already set up. A Budget with none ticks it (#370).
  accountNames = ["Savings"] as string[],
  existingCategories = [] as { name: string; hasTarget: boolean }[],
  savedAnalysis = null as SavedAnalysis | null,
} = {}) {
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
        sortStatementPayees={sortPayees}
        existingCategories={existingCategories}
        applyStatementPlan={applyPlan}
        savedAnalysis={savedAnalysis}
        savedAt={savedAnalysis ? "2026-12-27T15:00:00.000Z" : null}
        saveStatementAnalysis={saveAnalysis}
        clearStatementAnalysis={clearAnalysis}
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
  it("asks for the statement in a drop area with an upload button over the file input", () => {
    render();
    const area = container.querySelector('[data-testid="statement-drop-area"]')!;
    expect(area.textContent).toContain("Drag the file here");
    expect(area.textContent).toContain("Choose a file");
    const input = area.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.getAttribute("aria-label")).toBe("Bank statement file");
  });

  it("finds the card the statement paid and opens it with what it owes", async () => {
    render();
    await chooseFile();
    expect(container.textContent).toContain("Match statement.csv's columns");

    act(() => button("Find my cards").click());
    expect(container.textContent).toContain("Read 4 transactions from Jun 2026 to Aug 2026.");
    expect(container.textContent).toContain("That's 3 months; 6 give better suggestions.");
    const cards = container.querySelectorAll('[data-testid="statement-card"]');
    expect(cards).toHaveLength(1);
    expect(cards[0].querySelector<HTMLInputElement>('input[aria-label="Card name"]')!.value).toBe("Isracard - 1234");
    expect(cards[0].textContent).toContain("3 charges, about $1,500.00 a month");

    type(cards[0].querySelector<HTMLInputElement>('input[type="number"]')!, "900");
    await act(async () => button("Open 1 card").click());

    const sent = open.mock.calls[0][0] as FormData;
    expect(sent.get("budgetId")).toBe("b-1");
    expect(JSON.parse(String(sent.get("cards")))).toEqual([{ name: "Isracard - 1234", owed: 900 }]);
    expect(container.textContent).toContain("1 card is open.");
    expect(container.querySelector('a[href="/accounts/acc-1"]')).not.toBeNull();

    // Saved already, as the spending step would start: leaving the page now loses nothing (#382).
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900)); // the save waits for changes to settle
    });
    expect(saveAnalysis).toHaveBeenCalledTimes(1);
    expect(saveAnalysis.mock.calls[0][0].analysis).toMatchObject({ version: 1, step: "spending", months: 3, sorted: false });
  });

  it("adds a card's own statement and sorts spending with only payee names sent", async () => {
    readImportFile.mockImplementation(async (file: File) => (file.name === "card.csv" ? CARD_TABLE : TABLE));
    sortPayees.mockResolvedValue({ groups: [{ index: 0, group: "groceries" }, { index: 1, group: "subscriptions" }] });
    render({ columnDetection: true });
    await chooseFile();
    act(() => button("Find my cards").click());
    await act(async () => button("Open 1 card").click());

    act(() => button("Sort my spending").click());
    expect(container.querySelectorAll('[data-testid="card-file"]')).toHaveLength(1);
    act(() => button("Add its statement").click());
    await chooseFile("card.csv");
    act(() => button("Read this statement").click());
    expect(container.textContent).toContain("4 transactions read from card.csv");

    await act(async () => button("Sort my spending").click());
    await act(async () => {}); // let the sorting answer land
    expect(sortPayees).toHaveBeenCalledWith({ budgetId: "b-1", names: ["Shufersal", "Netflix"] });
    expect(container.textContent).toContain("Here's your spending by group.");
    const groups = container.querySelector('[data-testid="spending-groups"]')!.textContent!;
    // Shufersal: 300 + 450 - 60 = 690 over the bank statement's 3 months.
    expect(groups).toContain("Groceries$230.00 a month");
    expect(groups).toContain("Subscriptions$16.67 a month");
    // The card's own charges on the bank statement don't count twice.
    expect(container.textContent).not.toContain("ISRACARD");
  });

  it("suggests categories and targets with a goal, and applies only the kept ones", async () => {
    readImportFile.mockImplementation(async (file: File) => (file.name === "card.csv" ? CARD_TABLE : TABLE));
    sortPayees.mockResolvedValue({ groups: [{ index: 0, group: "groceries" }, { index: 1, group: "subscriptions" }] });
    render({ columnDetection: true, existingCategories: [{ name: "Groceries", hasTarget: true }] });
    await chooseFile();
    act(() => button("Find my cards").click());
    act(() => button("Skip cards").click());
    act(() => button("Add its statement").click());
    await chooseFile("card.csv");
    act(() => button("Read this statement").click());
    await act(async () => button("Sort my spending").click());
    await act(async () => {}); // let the sorting answer land

    act(() => button("Set my goals").click());
    // $4,000 a month came in and $1,500 went out: the goals start with an emergency fund of 3 months' spending.
    const flow = container.querySelector('[data-testid="statement-cash-flow"]')!.textContent;
    expect(flow).toContain("Each month about $4,000.00 came into the bank account and $1,500.00 went out.");
    expect(flow).toContain("about $2,500.00 a month left over");
    const amount = container.querySelector<HTMLInputElement>('input[aria-label="Amount: Emergency fund"]')!;
    expect(amount.value).toBe("4500");
    type(amount, "5000");
    act(() => button("Suggest my plan").click());

    const rows = [...container.querySelectorAll('[data-testid="plan-category"]')];
    const row = (name: string) => rows.find((r) => r.textContent?.includes(name))!;
    // Netflix was seen once: a yearly target. Groceries is the Budget's, with a target: left unticked.
    expect(row("Subscriptions").textContent).toContain("$50.00 a year, due");
    expect(row("Groceries").textContent).toContain("Already has a target");
    expect(row("Groceries").querySelector<HTMLInputElement>("input")!.checked).toBe(false);
    expect(row("Emergency fund").textContent).toContain("$5,000.00 by");

    await act(async () => button("Add 2 items to my budget").click());
    const sent = applyPlan.mock.calls[0][0] as FormData;
    const plan = String(sent.get("plan"));
    expect(JSON.parse(plan).groups.flatMap((g: { categories: { name: string }[] }) => g.categories.map((c) => c.name))).toEqual(
      expect.arrayContaining(["Emergency fund"]),
    );
    expect(plan).not.toContain("Groceries");
    expect(plan).not.toContain("Shufersal");
    expect(plan).not.toContain("Netflix");
    expect(container.textContent).toContain("2 categories were added and 2 targets were set.");
  });

  it("saves the analysis to the budget from the spending step on, without the statement rows", async () => {
    render();
    await chooseFile();
    act(() => button("Find my cards").click());
    act(() => button("Skip cards").click());
    act(() => button("Sort my spending").click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900)); // the save waits for changes to settle
    });

    expect(saveAnalysis).toHaveBeenCalledTimes(1);
    const { budgetId, analysis } = saveAnalysis.mock.calls[0][0];
    expect(budgetId).toBe("b-1");
    expect(analysis).toMatchObject({
      version: 1,
      step: "spending",
      months: 3,
      sorted: false,
      goals: [expect.objectContaining({ kind: "emergencyFund", amount: "4500" })],
      cashFlow: { income: 4_000_000, spending: 1_500_000 },
    });
    expect(analysis.payees.map((p: { name: string }) => p.name)).toEqual(["Isracard - 1234"]);
    expect(JSON.stringify(analysis)).not.toContain("Salary");
    expect(container.textContent).toContain("Saved to this budget");
  });

  it("picks up a saved analysis at its goals, without sorting again, and starts over on request", async () => {
    const savedAnalysis: SavedAnalysis = {
      version: 1,
      step: "goals",
      months: 3,
      payees: [
        {
          key: "shufersal",
          name: "Shufersal",
          total: 900_000,
          count: 3,
          cardLump: false,
          byMonth: { "2026-06": 300_000, "2026-07": 300_000, "2026-08": 300_000 },
          largest: { date: "2026-06-05", amount: 300_000 },
        },
      ],
      groups: { shufersal: "groceries" },
      sorted: true,
      goals: [{ id: 0, kind: "emergencyFund", name: "", amount: "5000", month: "2099-12" }],
    };
    render({ columnDetection: true, savedAnalysis });

    expect(container.textContent).toContain("You have an analysis saved on");
    expect(container.querySelector('input[type="file"]')).not.toBeNull();
    act(() => button("Pick it up").click());
    expect(container.textContent).toContain("Picked up where you left off.");
    expect(container.querySelector<HTMLInputElement>('input[aria-label="Amount: Emergency fund"]')!.value).toBe("5000");
    act(() => button("Suggest my plan").click());
    expect(container.textContent).toContain("$300.00 a month");
    expect(sortPayees).not.toHaveBeenCalled();

    await act(async () => button("Start over").click());
    expect(clearAnalysis).toHaveBeenCalledWith({ budgetId: "b-1" });
    expect(container.querySelector('input[type="file"]')).not.toBeNull();
  });

  it("skips the cards and lets the user sort when AI sorting is off", async () => {
    render();
    await chooseFile();
    act(() => button("Find my cards").click());
    act(() => button("Skip cards").click());
    act(() => button("Sort my spending").click());

    expect(sortPayees).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Pick a group for each payee below.");
    const payees = container.querySelectorAll('[data-testid="spending-payee"]');
    expect(payees).toHaveLength(1);
    expect(payees[0].textContent).toContain("Card charges with no statement added");
  });

  it("on a Budget with no account, opens the bank account with today's balance alongside the cards", async () => {
    open.mockResolvedValue({
      bank: { id: "acc-0", name: "Checking" },
      opened: [{ id: "acc-1", name: "Isracard 1234" }],
      skipped: [],
    });
    render({ accountNames: [] });
    await chooseFile();
    act(() => button("Find my cards").click());

    const bank = container.querySelector('[data-testid="statement-bank"]')!;
    expect(bank.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
    expect(bank.querySelector<HTMLInputElement>('input[aria-label="Bank account name"]')!.value).toBe("Checking");
    type(bank.querySelector<HTMLInputElement>('input[type="number"]')!, "-250");
    expect(button("Skip, open nothing")).toBeDefined();
    await act(async () => button("Open the bank account and 1 card").click());

    const sent = open.mock.calls[0][0] as FormData;
    expect(JSON.parse(String(sent.get("bank")))).toEqual({ name: "Checking", balance: -250 });
    expect(JSON.parse(String(sent.get("cards")))).toEqual([{ name: "Isracard - 1234", owed: 0 }]);
    expect(container.textContent).toContain("The bank account and 1 card are open.");
    expect(container.querySelector('a[href="/accounts/acc-0"]')).not.toBeNull();
  });

  it("sends no bank account when the user unticks it", async () => {
    render({ accountNames: [] });
    await chooseFile();
    act(() => button("Find my cards").click());
    const box = container.querySelector<HTMLInputElement>('[data-testid="statement-bank"] input[type="checkbox"]')!;
    act(() => box.click());
    await act(async () => button("Open 1 card").click());
    expect((open.mock.calls[0][0] as FormData).get("bank")).toBe("");
  });

  it("offers a card the Budget already has as already open, and lets the user add one", async () => {
    render({ accountNames: ["isracard - 1234"] });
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
