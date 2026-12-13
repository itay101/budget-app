/**
 * @jest-environment jsdom
 *
 * Covers #199: File Import's read error shows a translated message for a
 * failure the app knows (by its code) and the parser's own text otherwise.
 * Rendered with a react-dom client root + act, like the other component
 * tests here.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ImportFileError } from "@/components/ImportFailureReport";

jest.mock("@/app/(app)/accounts/importFailureActions", () => ({
  reportImportFailure: jest.fn(),
}));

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

describe("ImportFileError", () => {
  it("shows a known failure's message by its code", () => {
    act(() => root.render(<ImportFileError error={{ message: "ignored", code: "tooShort" }} reported={false} />));
    expect(container.textContent).toBe(
      "That file doesn't look like it has a header row and at least one transaction.",
    );
  });

  it("shows the parser's own text for an unknown failure, and the reported note", () => {
    act(() =>
      root.render(<ImportFileError error={{ message: "End of data reached", code: null }} reported />),
    );
    expect(container.textContent).toBe(
      "End of data reached" + "We kept a copy of this file and reported the problem so it can be fixed.",
    );
  });
});
