import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { blockUser, unblockUser } from "@/lib/userBlocking";
import { removeUser } from "@/lib/accountRemoval";
import { blockUserAction, removeUserAction, unblockUserAction } from "./actions";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next/navigation", () => ({
  notFound: jest.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/userBlocking", () => ({ blockUser: jest.fn(), unblockUser: jest.fn() }));
jest.mock("@/lib/accountRemoval", () => ({ removeUser: jest.fn() }));

const admin = { id: "admin-id", email: "admin@example.com" };

function form(userId: string): FormData {
  const formData = new FormData();
  formData.set("userId", userId);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.APP_ADMIN_EMAILS = "admin@example.com";
  jest.mocked(getCurrentUser).mockResolvedValue(admin as never);
  jest.mocked(blockUser).mockResolvedValue({ ok: true });
  jest.mocked(unblockUser).mockResolvedValue({ ok: true });
  jest.mocked(removeUser).mockResolvedValue({ ok: true });
});

it("blocks and unblocks as the App Admin, and refreshes the Users tab", async () => {
  await expect(blockUserAction(form("user-1"))).resolves.toEqual({});
  expect(blockUser).toHaveBeenCalledWith("user-1", admin);
  await expect(unblockUserAction(form("user-1"))).resolves.toEqual({});
  expect(unblockUser).toHaveBeenCalledWith("user-1", admin);
  expect(revalidatePath).toHaveBeenCalledWith("/manage/users");
});

it("answers a refusal inline", async () => {
  jest.mocked(blockUser).mockResolvedValue({ ok: false, error: { key: "cantManageYourself" } });
  await expect(blockUserAction(form("admin-id"))).resolves.toEqual({ error: { key: "cantManageYourself" } });
});

it("is a 404 for anyone but the App Admin", async () => {
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "other", email: "other@example.com" } as never);
  await expect(blockUserAction(form("user-1"))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(unblockUserAction(form("user-1"))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(removeUserAction(form("user-1"))).rejects.toThrow("NEXT_NOT_FOUND");
  expect(removeUser).not.toHaveBeenCalled();
  expect(blockUser).not.toHaveBeenCalled();
  expect(unblockUser).not.toHaveBeenCalled();
});

it("removes as the App Admin, answering a refusal inline", async () => {
  await expect(removeUserAction(form("user-1"))).resolves.toEqual({});
  expect(removeUser).toHaveBeenCalledWith("user-1", admin);
  jest.mocked(removeUser).mockResolvedValue({
    ok: false,
    error: { key: "userOwnsSharedBudget", values: { email: "someone@example.com" } },
  });
  await expect(removeUserAction(form("user-1"))).resolves.toEqual({
    error: { key: "userOwnsSharedBudget", values: { email: "someone@example.com" } },
  });
});
