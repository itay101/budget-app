import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { cancelAppInvite, resendAppInvite, sendAppInvite } from "@/lib/appInvites";
import { cancelAppInviteAction, resendAppInviteAction, sendAppInviteAction } from "./actions";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next/headers", () => ({
  headers: jest.fn(async () => new Headers({ origin: "https://app.example.com" })),
}));
jest.mock("next/navigation", () => ({
  notFound: jest.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/prisma", () => ({ prisma: { appInvite: { findUnique: jest.fn() } } }));
jest.mock("@/lib/appInvites", () => ({
  sendAppInvite: jest.fn(),
  cancelAppInvite: jest.fn(),
  resendAppInvite: jest.fn(),
}));

const admin = { id: "admin-id", email: "admin@example.com" };
const invite = { id: "inv-1", email: "new@example.com", usedAt: null };

function form(name: string, value: string): FormData {
  const formData = new FormData();
  formData.set(name, value);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.APP_ADMIN_EMAILS = "admin@example.com";
  jest.mocked(getCurrentUser).mockResolvedValue(admin as never);
  jest.mocked(prisma.appInvite.findUnique).mockResolvedValue(invite as never);
  jest.mocked(sendAppInvite).mockResolvedValue({ ok: true, invite: invite as never, link: "https://app.example.com/welcome/tok" });
  jest.mocked(resendAppInvite).mockResolvedValue({ ok: true, invite: invite as never, link: "https://app.example.com/welcome/new" });
});

afterAll(() => {
  delete process.env.APP_ADMIN_EMAILS;
});

describe("only the App Admin", () => {
  it("gets a 404 from every action otherwise, and nothing is sent or cancelled", async () => {
    jest.mocked(getCurrentUser).mockResolvedValue({ id: "u", email: "someone@example.com" } as never);

    await expect(sendAppInviteAction(form("email", "new@example.com"))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(cancelAppInviteAction(form("inviteId", "inv-1"))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(resendAppInviteAction(form("inviteId", "inv-1"))).rejects.toThrow("NEXT_NOT_FOUND");

    expect(notFound).toHaveBeenCalledTimes(3);
    expect(sendAppInvite).not.toHaveBeenCalled();
    expect(cancelAppInvite).not.toHaveBeenCalled();
    expect(resendAppInvite).not.toHaveBeenCalled();
  });
});

describe("sendAppInviteAction", () => {
  it("sends from the request's origin and hands back the one-time link", async () => {
    const result = await sendAppInviteAction(form("email", "New@Example.com"));
    expect(sendAppInvite).toHaveBeenCalledWith({
      email: "New@Example.com",
      inviter: admin,
      origin: "https://app.example.com",
    });
    expect(result).toEqual({ link: "https://app.example.com/welcome/tok", email: "new@example.com" });
  });

  it("passes a refusal back for the form to show", async () => {
    jest.mocked(sendAppInvite).mockResolvedValue({
      ok: false,
      error: { key: "appInviteAccountExists", values: { email: "x@example.com" } },
    });
    expect(await sendAppInviteAction(form("email", "x@example.com"))).toEqual({
      error: { key: "appInviteAccountExists", values: { email: "x@example.com" } },
    });
  });
});

describe("cancelAppInviteAction", () => {
  it("cancels the invite the form names", async () => {
    await cancelAppInviteAction(form("inviteId", "inv-1"));
    expect(prisma.appInvite.findUnique).toHaveBeenCalledWith({ where: { id: "inv-1" } });
    expect(cancelAppInvite).toHaveBeenCalledWith(invite);
  });

  it("does nothing for an invite that's already gone", async () => {
    jest.mocked(prisma.appInvite.findUnique).mockResolvedValue(null);
    await cancelAppInviteAction(form("inviteId", "inv-1"));
    expect(cancelAppInvite).not.toHaveBeenCalled();
  });
});

describe("resendAppInviteAction", () => {
  it("resends and hands back the new link", async () => {
    const result = await resendAppInviteAction(form("inviteId", "inv-1"));
    expect(resendAppInvite).toHaveBeenCalledWith(invite, admin, "https://app.example.com");
    expect(result).toEqual({ link: "https://app.example.com/welcome/new", email: "new@example.com" });
  });

  it("says so when the invite was cancelled or used meanwhile", async () => {
    jest.mocked(prisma.appInvite.findUnique).mockResolvedValue(null);
    expect(await resendAppInviteAction(form("inviteId", "inv-1"))).toEqual({ error: { key: "appInviteGone" } });
    expect(resendAppInvite).not.toHaveBeenCalled();
  });
});
