/**
 * @jest-environment jsdom
 *
 * Covers #299: a category group section as a drop target, for a dragged
 * category (to the end of the group) and a dragged group (before or after
 * this one, by which half it's dropped on). jsdom has no drag events, so
 * the hook's handlers are called with stand-in events.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CATEGORY_DRAG_TYPE, GROUP_DRAG_TYPE, useSectionDrop } from "@/components/useSectionDrop";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

const onCategory = jest.fn();
const onGroup = jest.fn();

function Section() {
  const drop = useSectionDrop({ groupId: "fun", nextGroupId: "savings", onCategory, onGroup });
  return (
    <div id="section" {...drop.handlers} className={drop.className}>
      <span id="row" />
    </div>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(<Section />);
  });
  // The section spans 100px to 140px down the page.
  section().getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function section() {
  return container.querySelector<HTMLElement>("#section")!;
}

/** Fires a drag event carrying `data` on the section (jsdom has no DragEvent). */
function fire(type: "dragover" | "dragleave" | "drop", data: Record<string, string>, clientY = 110, relatedTarget: Node | null = null) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY, relatedTarget });
  Object.defineProperty(event, "dataTransfer", {
    value: { types: Object.keys(data), dropEffect: "", getData: (key: string) => data[key] ?? "" },
  });
  act(() => {
    section().dispatchEvent(event);
  });
}

describe("useSectionDrop", () => {
  it("drops a category at the end of the group, tinting the section while over it", () => {
    fire("dragover", { [CATEGORY_DRAG_TYPE]: "rent" });
    expect(section().className).toBe("bg-brand-700/5");

    fire("drop", { [CATEGORY_DRAG_TYPE]: "rent" });
    expect(onCategory).toHaveBeenCalledWith("rent");
    expect(onGroup).not.toHaveBeenCalled();
    expect(section().className).toBe("");
  });

  it("puts a group dropped on the top half before this one", () => {
    fire("dragover", { [GROUP_DRAG_TYPE]: "bills" }, 110);
    expect(section().className).toBe("border-t-2 border-t-brand-700");

    fire("drop", { [GROUP_DRAG_TYPE]: "bills" }, 110);
    expect(onGroup).toHaveBeenCalledWith("bills", "fun");
  });

  it("puts a group dropped on the bottom half after this one", () => {
    fire("dragover", { [GROUP_DRAG_TYPE]: "bills" }, 135);
    expect(section().className).toBe("border-b-2 border-b-brand-700");

    fire("drop", { [GROUP_DRAG_TYPE]: "bills" }, 135);
    expect(onGroup).toHaveBeenCalledWith("bills", "savings");
  });

  it("ignores a group dropped on itself", () => {
    fire("drop", { [GROUP_DRAG_TYPE]: "fun" });
    expect(onGroup).not.toHaveBeenCalled();
  });

  it("clears the marker on leaving the section, not on moving between its rows", () => {
    fire("dragover", { [GROUP_DRAG_TYPE]: "bills" });
    fire("dragleave", { [GROUP_DRAG_TYPE]: "bills" }, 110, container.querySelector("#row"));
    expect(section().className).toBe("border-t-2 border-t-brand-700");

    fire("dragleave", { [GROUP_DRAG_TYPE]: "bills" }, 110, null);
    expect(section().className).toBe("");
  });
});
