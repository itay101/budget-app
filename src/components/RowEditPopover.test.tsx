/**
 * @jest-environment jsdom
 *
 * Covers #299: the pencil and edit box shared by the budget page's
 * category rows and group headers. Rendered like SidebarAccountRow's test
 * (react-dom client root + act, no @testing-library/react).
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HandleSpacer, RowEditPopover, dragHandleClass, showOnRowHover, type RowMoves } from "@/components/RowEditPopover";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: {
  onRename?: (name: string) => Promise<void>;
  moves?: RowMoves;
  nameNote?: string;
  error?: string | null;
  footer?: (close: () => void) => React.ReactNode;
}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <RowEditPopover
        triggerLabel="Rename or hide category"
        triggerClassName={showOnRowHover}
        title="Edit category"
        nameLabel="Category name"
        name="Groceries"
        pending={false}
        onRename={props.onRename ?? jest.fn().mockResolvedValue(undefined)}
        nameNote={props.nameNote}
        error={props.error}
        moves={props.moves}
        footer={props.footer}
      />,
    );
  });
}

function pencil() {
  return container.querySelector<HTMLButtonElement>('button[title="Rename or hide category"]')!;
}

function box() {
  return document.body.querySelector<HTMLElement>('[role="dialog"]');
}

function button(text: string) {
  return [...box()!.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
}

function open() {
  act(() => pencil().click());
}

function typeName(value: string) {
  const input = box()!.querySelector("input")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function save() {
  await act(async () => {
    box()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

describe("RowEditPopover", () => {
  it("hides its pencil until the row is hovered or focused, except on touch screens", () => {
    render({});
    expect(pencil().className).toContain("opacity-0");
    expect(pencil().className).toContain("group-hover/row:opacity-100");
    expect(pencil().className).toContain("focus-visible:opacity-100");
    expect(pencil().className).toContain("pointer-coarse:opacity-100");
    expect(box()).toBeNull();
  });

  it("opens a titled box with the name filled in", () => {
    render({});
    open();
    expect(box()!.getAttribute("aria-label")).toBe("Edit category");
    expect(box()!.querySelector("input")!.value).toBe("Groceries");
    expect(pencil().getAttribute("aria-expanded")).toBe("true");
  });

  it("renames with the trimmed name and closes", async () => {
    const onRename = jest.fn().mockResolvedValue(undefined);
    render({ onRename });
    open();
    typeName("  Food  ");
    await save();
    expect(onRename).toHaveBeenCalledWith("Food");
    expect(box()).toBeNull();
  });

  it("just closes on an unchanged name", async () => {
    const onRename = jest.fn();
    render({ onRename });
    open();
    await save();
    expect(onRename).not.toHaveBeenCalled();
    expect(box()).toBeNull();
  });

  it("stays open when the rename is refused", async () => {
    render({ onRename: jest.fn().mockRejectedValue(new Error("taken")) });
    open();
    typeName("Food");
    await save();
    expect(box()).not.toBeNull();
  });

  it("shows a note in place of the name field when the name can't change", () => {
    render({ nameNote: "A payment category takes its card's name." });
    open();
    expect(box()!.querySelector("input")).toBeNull();
    expect(box()!.textContent).toContain("A payment category takes its card's name.");
  });

  it("shows an error", () => {
    render({ error: "Something went wrong" });
    open();
    expect(box()!.textContent).toContain("Something went wrong");
  });

  it("moves up, closing the box first, and turns off a way it can't move", () => {
    const up = jest.fn();
    render({ moves: { up } });
    open();
    expect(button("Move down").disabled).toBe(true);
    act(() => button("Move up").click());
    expect(up).toHaveBeenCalledTimes(1);
    expect(box()).toBeNull();
  });

  it("moves down", () => {
    const down = jest.fn();
    render({ moves: { down } });
    open();
    expect(button("Move up").disabled).toBe(true);
    act(() => button("Move down").click());
    expect(down).toHaveBeenCalledTimes(1);
  });

  it("leaves out the move buttons when the row can't move", () => {
    render({ moves: {} });
    open();
    expect(box()!.textContent).not.toContain("Move up");
  });

  it("hands the footer a close", () => {
    render({
      footer: (close) => (
        <button type="button" onClick={close}>
          Hide category
        </button>
      ),
    });
    open();
    act(() => button("Hide category").click());
    expect(box()).toBeNull();
  });
});

describe("dragHandleClass", () => {
  it("shows on hover like the other tools but leaves touch screens out", () => {
    const className = dragHandleClass(showOnRowHover);
    expect(className).toContain("group-hover/row:opacity-100");
    expect(className).toContain("pointer-coarse:hidden");
    expect(className).toContain("cursor-grab");
  });
});

describe("HandleSpacer", () => {
  it("keeps a handle-wide gap that screen readers skip", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
      root = createRoot(container);
      root.render(<HandleSpacer />);
    });
    const spacer = container.firstElementChild!;
    expect(spacer.getAttribute("aria-hidden")).toBe("true");
    expect(spacer.className).toContain("invisible");
  });
});
