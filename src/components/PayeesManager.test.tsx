/**
 * @jest-environment jsdom
 *
 * Covers #274 (ADR 0020): the Payees page's rename, Combine, hide and
 * delete controls, and #276 (ADR 0021): each payee's rename rules.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PayeesManager, type PayeeActions } from "@/components/PayeesManager";
import type { PayeeRow } from "@/lib/payeesView";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let actions: { [K in keyof PayeeActions]: jest.Mock };

function payee(id: string, name: string, overrides: Partial<PayeeRow> = {}): PayeeRow {
  return { id, name, hidden: false, locked: false, transactionCount: 1, scheduledCount: 0, renameRules: [], ...overrides };
}

const amazon = payee("p1", "Amazon", {
  transactionCount: 12,
  renameRules: [{ id: "r1", kind: "STARTS_WITH", text: "AMZN" }],
});
const amzn = payee("p2", "AMZN Mktp", { transactionCount: 3 });
const typo = payee("p3", "Shuferal", { transactionCount: 0 });
const unusedWithRules = payee("p6", "Pizza Corner", {
  transactionCount: 0,
  renameRules: [
    { id: "r2", kind: "CONTAINS", text: "PIZZA" },
    { id: "r3", kind: "IS", text: "PZ CORNER" },
  ],
});
const oldGym = payee("p4", "Old Gym", { hidden: true, transactionCount: 4 });
const starting = payee("p5", "Starting Balance", { locked: true });
const all = [amazon, amzn, typo, unusedWithRules, oldGym, starting];

beforeEach(() => {
  actions = {
    renamePayee: jest.fn(() => Promise.resolve(undefined)),
    setPayeeHidden: jest.fn(() => Promise.resolve()),
    combinePayees: jest.fn(() => Promise.resolve()),
    deletePayee: jest.fn(() => Promise.resolve()),
    addPayeeRenameRule: jest.fn(() => Promise.resolve()),
    updatePayeeRenameRule: jest.fn(() => Promise.resolve()),
    deletePayeeRenameRule: jest.fn(() => Promise.resolve()),
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<PayeesManager budgetId="b1" payees={all} actions={actions} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function select(element: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  act(() => {
    setter.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function rulesPanel(): HTMLElement {
  const panel = [...container.querySelectorAll("section")].find((s) =>
    s.getAttribute("aria-label")?.startsWith("Rename rules for"),
  );
  if (!panel) throw new Error("No rules panel");
  return panel;
}

function nameInput(): HTMLInputElement {
  return container.querySelector<HTMLInputElement>("input[aria-label='Payee name']")!;
}

function rowOf(name: string): HTMLLIElement {
  const row = [...container.querySelectorAll("li")].find((li) => li.textContent?.includes(name));
  if (!row) throw new Error(`No row for ${name}`);
  return row as HTMLLIElement;
}

function buttonIn(scope: ParentNode, label: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find(
    (b) => b.title === label || b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`No ${label} button`);
  return found;
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}

function formData(mock: jest.Mock): Record<string, string> {
  return Object.fromEntries((mock.mock.calls[0][0] as FormData).entries()) as Record<string, string>;
}

describe("PayeesManager", () => {
  it("lists payees with their usage, hidden ones apart, and built-ins locked", () => {
    expect(rowOf("Amazon").textContent).toContain("12 transactions");
    expect(rowOf("Shuferal").textContent).toContain("Not used");
    expect(container.querySelector("details")?.textContent).toContain("Hidden (1)");
    const builtIn = rowOf("Starting Balance");
    expect(builtIn.textContent).toContain("Built in");
    expect(builtIn.querySelector("input[type=checkbox]")).toHaveProperty("disabled", true);
    expect(builtIn.querySelectorAll("button")).toHaveLength(0);
  });

  it("filters by search, opening the hidden list when it matches", () => {
    type(container.querySelector("input[type=search]")!, "gym");
    expect(container.querySelector("ul")?.textContent ?? "").not.toContain("Amazon");
    expect(container.querySelector("details")?.open).toBe(true);
  });

  it("renames a payee", async () => {
    await click(buttonIn(rowOf("Shuferal"), "Rename"));
    type(nameInput(), "Shufersal");
    await click(buttonIn(container, "Save"));
    expect(formData(actions.renamePayee)).toEqual({ payeeId: "p3", name: "Shufersal" });
  });

  it("offers to Combine when the new name is another payee's", async () => {
    await click(buttonIn(rowOf("AMZN Mktp"), "Rename"));
    type(nameInput(), "amazon");
    await click(buttonIn(container, "Save"));

    expect(actions.renamePayee).not.toHaveBeenCalled();
    expect(container.querySelector("[role=alert]")?.textContent).toContain("Amazon already exists");
    await click(buttonIn(container, "Combine them"));
    expect(formData(actions.combinePayees)).toEqual({
      budgetId: "b1",
      keepPayeeId: "p1",
      payeeIds: JSON.stringify(["p2", "p1"]),
    });
  });

  it("offers to Combine when the server reports a clash the page didn't know", async () => {
    actions.renamePayee.mockResolvedValue({ clashWith: { id: "p1", name: "Amazon" } });
    await click(buttonIn(rowOf("Shuferal"), "Rename"));
    type(nameInput(), "Amazon Prime");
    await click(buttonIn(container, "Save"));
    expect(container.querySelector("[role=alert]")?.textContent).toContain("Amazon already exists");
  });

  it("leaves a built-in name to the server instead of offering to Combine", async () => {
    await click(buttonIn(rowOf("Shuferal"), "Rename"));
    type(nameInput(), "starting balance");
    await click(buttonIn(container, "Save"));
    expect(formData(actions.renamePayee)).toEqual({ payeeId: "p3", name: "starting balance" });
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("combines the selected payees into the most-used one by default", async () => {
    await click(rowOf("AMZN Mktp").querySelector<HTMLInputElement>("input[type=checkbox]")!);
    expect(container.textContent).toContain("Select one more payee");
    await click(rowOf("Amazon").querySelector<HTMLInputElement>("input[type=checkbox]")!);

    await click(buttonIn(container, "Combine into Amazon"));
    expect(formData(actions.combinePayees)).toEqual({
      budgetId: "b1",
      keepPayeeId: "p1",
      payeeIds: JSON.stringify(["p2", "p1"]),
    });
  });

  it("lets the person pick which payee stays", async () => {
    await click(rowOf("AMZN Mktp").querySelector<HTMLInputElement>("input[type=checkbox]")!);
    await click(rowOf("Amazon").querySelector<HTMLInputElement>("input[type=checkbox]")!);
    const panel = container.querySelector("section")!;
    const amznRadio = [...panel.querySelectorAll("label")].find((l) => l.textContent?.includes("AMZN"))!;
    await click(amznRadio.querySelector("input")!);
    await click(buttonIn(container, "Combine into AMZN Mktp"));
    expect(formData(actions.combinePayees).keepPayeeId).toBe("p2");
  });

  it("hides and unhides a payee", async () => {
    await click(buttonIn(rowOf("Amazon"), "Hide"));
    expect(formData(actions.setPayeeHidden)).toEqual({ payeeId: "p1", hidden: "true" });
    actions.setPayeeHidden.mockClear();
    await click(buttonIn(rowOf("Old Gym"), "Unhide"));
    expect(formData(actions.setPayeeHidden)).toEqual({ payeeId: "p4", hidden: "false" });
  });

  it("offers Delete only for an unused payee, after a confirm", async () => {
    expect(() => buttonIn(rowOf("Amazon"), "Delete")).toThrow();
    await click(buttonIn(rowOf("Shuferal"), "Delete"));
    await click(buttonIn(rowOf("Shuferal"), "Delete Shuferal"));
    expect(formData(actions.deletePayee)).toEqual({ payeeId: "p3" });
  });

  it("shows a refused action's error", async () => {
    actions.deletePayee.mockRejectedValue(new Error("Shuferal is still used by transactions."));
    await click(buttonIn(rowOf("Shuferal"), "Delete"));
    await click(buttonIn(rowOf("Shuferal"), "Delete Shuferal"));
    expect(container.textContent).toContain("still used");
  });

  it("says so when there are no payees", () => {
    act(() => root.render(<PayeesManager budgetId="b1" payees={[]} actions={actions} />));
    expect(container.textContent).toContain("No payees yet");
  });

  it("counts a payee's rename rules in its usage", () => {
    expect(rowOf("Amazon").textContent).toContain("1 rename rule");
    expect(rowOf("Pizza Corner").textContent).toContain("2 rename rules");
  });

  it("opens a payee's rename rules and lists them", async () => {
    const toggle = buttonIn(rowOf("Amazon"), "Rename rules");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(rulesPanel().getAttribute("aria-label")).toBe("Rename rules for Amazon");
    expect(rulesPanel().querySelector("ul")?.textContent).toContain("Starts with “AMZN”");
    await click(buttonIn(rulesPanel(), "Done"));
    expect(() => rulesPanel()).toThrow();
  });

  it("offers no rename rules on a built-in payee", () => {
    expect(() => buttonIn(rowOf("Starting Balance"), "Rename rules")).toThrow();
  });

  it("adds a rule, clearing the text once it's saved", async () => {
    await click(buttonIn(rowOf("AMZN Mktp"), "Rename rules"));
    expect(rulesPanel().textContent).toContain("No rules yet.");
    select(rulesPanel().querySelector<HTMLSelectElement>("select[aria-label='Imported name']")!, "ENDS_WITH");
    const text = rulesPanel().querySelector<HTMLInputElement>("input[aria-label='Text to match']")!;
    type(text, "  MKTP US ");
    await click(buttonIn(rulesPanel(), "Add rule"));
    expect(formData(actions.addPayeeRenameRule)).toEqual({ payeeId: "p2", kind: "ENDS_WITH", text: "MKTP US" });
    expect(text.value).toBe("");
  });

  it("keeps the text and shows the error when adding is refused", async () => {
    actions.addPayeeRenameRule.mockRejectedValue(new Error("Amazon already has a rule like this one"));
    await click(buttonIn(rowOf("AMZN Mktp"), "Rename rules"));
    const text = rulesPanel().querySelector<HTMLInputElement>("input[aria-label='Text to match']")!;
    type(text, "amzn");
    await click(buttonIn(rulesPanel(), "Add rule"));
    expect(rulesPanel().textContent).toContain("Amazon already has a rule like this one");
    expect(text.value).toBe("amzn");
  });

  it("edits a rule in place", async () => {
    await click(buttonIn(rowOf("Amazon"), "Rename rules"));
    await click(buttonIn(rulesPanel(), "Edit rule"));
    const list = rulesPanel().querySelector("ul")!;
    select(list.querySelector<HTMLSelectElement>("select")!, "IS");
    type(list.querySelector<HTMLInputElement>("input")!, "AMZN Mktp US");
    await click(buttonIn(list, "Save"));
    expect(formData(actions.updatePayeeRenameRule)).toEqual({ ruleId: "r1", kind: "IS", text: "AMZN Mktp US" });
  });

  it("removes a rule", async () => {
    await click(buttonIn(rowOf("Amazon"), "Rename rules"));
    await click(buttonIn(rulesPanel(), "Remove rule"));
    expect(formData(actions.deletePayeeRenameRule)).toEqual({ ruleId: "r1" });
  });

  it("says a delete takes the payee's rules with it", async () => {
    await click(buttonIn(rowOf("Pizza Corner"), "Delete"));
    await click(buttonIn(rowOf("Pizza Corner"), "Delete Pizza Corner and its 2 rules"));
    expect(formData(actions.deletePayee)).toEqual({ payeeId: "p6" });
  });
});
