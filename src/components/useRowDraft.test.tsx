/**
 * @jest-environment jsdom
 *
 * A register row's edit against saved values that change under it.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useRowDraft } from "@/components/useRowDraft";
import type { RowDraft } from "@/lib/transactionDraft";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const first: RowDraft = {
  date: "2026-11-01",
  payeeName: "Grocer",
  categoryId: "food",
  memo: "",
  inflow: "",
  outflow: "10",
  splitLines: null,
};

let root: Root;
let row: ReturnType<typeof useRowDraft>;

function Row({ saved, report }: { saved: RowDraft; report: (value: typeof row) => void }) {
  report(useRowDraft(saved));
  return null;
}

const show = (saved: RowDraft) =>
  act(() =>
    root.render(
      <Row
        saved={saved}
        report={(value) => {
          row = value;
        }}
      />,
    ),
  );

beforeEach(() => {
  root = createRoot(document.createElement("div"));
  show(first);
});

afterEach(() => act(() => root.unmount()));

it("follows the saved values while untouched", () => {
  show({ ...first, outflow: "12" });
  expect(row.draft.outflow).toBe("12");
  expect(row.isDirty).toBe(false);
});

it("keeps an edit in progress, and cancels back to the newer values", () => {
  act(() => row.patch({ memo: "mine" }));
  show({ ...first, outflow: "12" });
  expect(row.draft).toMatchObject({ memo: "mine", outflow: "12" });
  expect(row.isDirty).toBe(true);

  act(() => row.reset());
  expect(row.draft).toEqual({ ...first, outflow: "12" });
});

it("is clean after a save whose refreshed row arrives afterwards", () => {
  act(() => row.patch({ payeeName: "Market " }));
  const onSaved = row.startSave();
  act(() => onSaved());
  expect(row.isDirty).toBe(false);
  expect(row.committed.payeeName).toBe("Market ");

  show({ ...first, payeeName: "Market" });
  expect(row.draft.payeeName).toBe("Market");
  expect(row.isDirty).toBe(false);
});

it("is clean after a save whose refreshed row arrives first", () => {
  act(() => row.patch({ payeeName: "Market " }));
  const onSaved = row.startSave();
  show({ ...first, payeeName: "Market" });
  act(() => onSaved());
  expect(row.draft.payeeName).toBe("Market");
  expect(row.isDirty).toBe(false);
});

it("keeps what was typed while the save was running", () => {
  act(() => row.patch({ payeeName: "Market" }));
  const onSaved = row.startSave();
  act(() => row.patch({ memo: "late" }));
  show({ ...first, payeeName: "Market" });
  act(() => onSaved());
  expect(row.draft).toEqual({ ...first, payeeName: "Market", memo: "late" });
  expect(row.isDirty).toBe(true);
});
