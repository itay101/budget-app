/**
 * @jest-environment jsdom
 *
 * Covers #359-#362: the Manage page's list of users shows account facts
 * only, puts no actions on removed accounts and only Start over on the App
 * Admin's own row, Block takes a second press that names the email,
 * Remove also waits for the email to be typed, and Start over says how
 * many budgets move to the archive.
 * Rendered with a react-dom client root + act, like the other component
 * tests.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AppUsersList, type AppUserView } from "@/components/AppUsersList";

jest.mock("@/lib/prisma", () => ({ prisma: {} }));
jest.mock("@/lib/supabase/admin", () => ({ createAdminClient: jest.fn() }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function view(overrides: Partial<AppUserView>): AppUserView {
  return {
    id: "u",
    email: "u@example.com",
    joined: "Dec 1, 2026",
    lastSignIn: null,
    arrivedBy: "other",
    ownedBudgets: 0,
    archivedBudgets: 0,
    sharedBudgets: 0,
    start: { kind: "noBudget" },
    status: "active",
    isYou: false,
    ...overrides,
  };
}

const blockUser = jest.fn(async () => ({}));
const unblockUser = jest.fn(async () => ({}));
const removeUser = jest.fn(async () => ({}));
const startOverUser = jest.fn(async () => ({}));

function render(users: AppUserView[]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <AppUsersList
        users={users}
        blockUser={blockUser}
        unblockUser={unblockUser}
        removeUser={removeUser}
        startOverUser={startOverUser}
      />,
    );
  });
}

function row(email: string): HTMLLIElement {
  const item = [...container.querySelectorAll("li")].find((li) => li.textContent?.includes(email));
  if (!item) throw new Error(`No row for ${email}`);
  return item;
}

function button(scope: HTMLElement, text: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find((b) => b.textContent === text);
  if (!found) throw new Error(`No button "${text}"`);
  return found;
}

beforeEach(() => jest.clearAllMocks());

it("shows each user's account facts", () => {
  render([
    view({
      email: "new@example.com",
      lastSignIn: "Dec 27, 2026",
      arrivedBy: "appInvite",
      ownedBudgets: 1,
      sharedBudgets: 2,
      archivedBudgets: 1,
      start: { kind: "inProgress", done: 2 },
    }),
  ]);
  const text = row("new@example.com").textContent;
  expect(text).toContain("Dec 27, 2026");
  expect(text).toContain("App Invite");
  expect(text).toContain("1 of their own · 2 shared · 1 archived");
  expect(text).toContain("2 of 3 steps");
});

it("says when someone never signed in and has no budget of their own", () => {
  render([view({ email: "quiet@example.com" })]);
  const text = row("quiet@example.com").textContent;
  expect(text).toContain("Never");
  expect(text).toContain("None of their own");
  expect(text).toContain("Not started");
});

it("puts only Start over on the App Admin's own row, and nothing on a removed account", () => {
  render([
    view({ id: "me", email: "me@example.com", isYou: true }),
    view({ id: "gone", email: "gone@example.com", status: "removed" }),
  ]);
  expect(row("me@example.com").textContent).toContain("You");
  expect([...row("me@example.com").querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Start over"]);
  expect(row("gone@example.com").textContent).toContain("Removed");
  expect(row("gone@example.com").querySelectorAll("button")).toHaveLength(0);
});

it("blocks only after a second press that names the email", async () => {
  render([view({ id: "user-1", email: "someone@example.com" })]);
  const item = row("someone@example.com");
  act(() => button(item, "Block").click());
  expect(blockUser).not.toHaveBeenCalled();
  expect(item.textContent).toContain("Nothing is deleted.");
  await act(async () => button(item, "Block someone@example.com").click());
  expect(blockUser).toHaveBeenCalledTimes(1);
  expect((blockUser.mock.calls[0] as unknown as [FormData])[0].get("userId")).toBe("user-1");
});

it("lets the second press be called off", () => {
  render([view({ email: "someone@example.com" })]);
  const item = row("someone@example.com");
  act(() => button(item, "Block").click());
  act(() => button(item, "Keep access").click());
  expect(button(item, "Block")).toBeTruthy();
  expect(blockUser).not.toHaveBeenCalled();
});

it("unblocks a blocked user with one press", async () => {
  render([view({ id: "user-2", email: "blocked@example.com", status: "blocked" })]);
  const item = row("blocked@example.com");
  expect(item.textContent).toContain("Blocked");
  await act(async () => button(item, "Unblock").click());
  expect(unblockUser).toHaveBeenCalledTimes(1);
});

it("shows a refusal inline", async () => {
  blockUser.mockResolvedValueOnce({ error: { key: "userGone" } } as never);
  render([view({ email: "someone@example.com" })]);
  const item = row("someone@example.com");
  act(() => button(item, "Block").click());
  await act(async () => button(item, "Block someone@example.com").click());
  expect(item.querySelector("[role=alert]")?.textContent).toBe("That user no longer exists.");
});

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("removes only once the email is typed on the second press", async () => {
  render([view({ id: "user-3", email: "leaving@example.com" })]);
  const item = row("leaving@example.com");
  act(() => button(item, "Remove").click());
  expect(item.textContent).toContain("It can't be undone.");
  const confirm = button(item, "Remove leaving@example.com");
  expect(confirm.disabled).toBe(true);
  const input = item.querySelector<HTMLInputElement>('input[aria-label="Their email"]');
  if (!input) throw new Error("No email box");
  act(() => typeInto(input, "someone-else@example.com"));
  expect(confirm.disabled).toBe(true);
  act(() => typeInto(input, " Leaving@Example.com "));
  expect(button(item, "Remove leaving@example.com").disabled).toBe(false);
  await act(async () => button(item, "Remove leaving@example.com").click());
  expect(removeUser).toHaveBeenCalledTimes(1);
  expect((removeUser.mock.calls[0] as unknown as [FormData])[0].get("userId")).toBe("user-3");
});

it("offers Remove on a blocked user too", () => {
  render([view({ email: "blocked@example.com", status: "blocked" })]);
  expect(button(row("blocked@example.com"), "Remove")).toBeTruthy();
});

it("starts a user over after a second press that says how many budgets move", async () => {
  render([view({ id: "user-4", email: "again@example.com", ownedBudgets: 2 })]);
  const item = row("again@example.com");
  act(() => button(item, "Start over").click());
  expect(item.textContent).toContain("Their 2 budgets move to the archive, kept as they are.");
  await act(async () => button(item, "Start again@example.com over").click());
  expect(startOverUser).toHaveBeenCalledTimes(1);
  expect((startOverUser.mock.calls[0] as unknown as [FormData])[0].get("userId")).toBe("user-4");
});

it("words Start over for the App Admin's own account", () => {
  render([view({ id: "me", email: "me@example.com", isYou: true, ownedBudgets: 1 })]);
  const item = row("me@example.com");
  act(() => button(item, "Start over").click());
  expect(item.textContent).toContain("Your 1 budget moves to the archive, kept as it is.");
  expect(button(item, "Start my account over")).toBeTruthy();
});
