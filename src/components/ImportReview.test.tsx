/**
 * @jest-environment jsdom
 *
 * Covers #272: an Unapproved row's review strip and the "Approve all" bar.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  ApproveAllBar,
  ImportReviewProvider,
  ImportReviewStrip,
  type ImportReviewRow,
} from "@/components/ImportReview";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const approveTransactions = jest.fn(() => Promise.resolve());
const unmatchTransaction = jest.fn(() => Promise.resolve());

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

function renderWithProvider(node: React.ReactNode) {
  act(() =>
    root.render(
      <ImportReviewProvider approveTransactions={approveTransactions} unmatchTransaction={unmatchTransaction}>
        {node}
      </ImportReviewProvider>,
    ),
  );
}

const row: ImportReviewRow = {
  id: "t1",
  approved: false,
  matched: false,
  importedDate: "2026-12-10T00:00:00.000Z",
  importedPayeeName: "COFFEE SHOP 12",
};

function button(name: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(name));
  if (!found) throw new Error(`No ${name} button`);
  return found;
}

describe("ImportReviewStrip", () => {
  it("shows a new import with Approve only, and approves that row", async () => {
    renderWithProvider(<ImportReviewStrip row={row} />);
    expect(container.textContent).toContain("Imported");
    expect(container.textContent).not.toContain("Unmatch");

    await act(async () => button("Approve").click());
    const formData = (approveTransactions.mock.calls[0] as unknown as [FormData])[0];
    expect(formData.get("transactionIds")).toBe(JSON.stringify(["t1"]));
  });

  it("shows a match with the file's payee and date, and can unmatch it", async () => {
    renderWithProvider(<ImportReviewStrip row={{ ...row, matched: true }} />);
    expect(container.textContent).toContain("Matched with the import of COFFEE SHOP 12 on Dec 10, 2026");

    await act(async () => button("Unmatch").click());
    const formData = (unmatchTransaction.mock.calls[0] as unknown as [FormData])[0];
    expect(formData.get("transactionId")).toBe("t1");
  });

  it("renders nothing for an approved row or outside a provider", () => {
    renderWithProvider(<ImportReviewStrip row={{ ...row, approved: true }} />);
    expect(container.textContent).toBe("");
    act(() => root.render(<ImportReviewStrip row={row} />));
    expect(container.textContent).toBe("");
  });
});

describe("ApproveAllBar", () => {
  it("counts the waiting rows and approves them all", async () => {
    renderWithProvider(<ApproveAllBar transactionIds={["t1", "t2"]} />);
    expect(container.textContent).toContain("2 imported transactions wait for review");

    await act(async () => button("Approve all (2)").click());
    const formData = (approveTransactions.mock.calls[0] as unknown as [FormData])[0];
    expect(formData.get("transactionIds")).toBe(JSON.stringify(["t1", "t2"]));
  });

  it("renders nothing when no row is waiting", () => {
    renderWithProvider(<ApproveAllBar transactionIds={[]} />);
    expect(container.textContent).toBe("");
  });
});
