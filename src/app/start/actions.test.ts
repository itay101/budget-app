import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { createFirstBudget } from "@/lib/firstBudget";
import { startFirstBudget } from "./actions";

const jar = { set: jest.fn() };
jest.mock("next/headers", () => ({ cookies: jest.fn(async () => jar) }));
jest.mock("next/navigation", () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));
jest.mock("@/lib/prisma", () => ({ prisma: { user: { update: jest.fn() } } }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/firstBudget", () => ({
  createFirstBudget: jest.fn(),
  parseStartChoice: jest.requireActual("@/lib/firstBudget").parseStartChoice,
}));

function form(locale: string, currency: string, start?: string): FormData {
  const formData = new FormData();
  formData.set("locale", locale);
  formData.set("currency", currency);
  if (start) formData.set("start", start);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createFirstBudget).mockResolvedValue({ id: "new-budget" } as never);
});

it("saves the language, makes the first Budget and opens it", async () => {
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "user-1", startOverAt: null } as never);
  await expect(startFirstBudget(form("he", "ils"))).rejects.toThrow("NEXT_REDIRECT /budget");
  expect(prisma.user.update).toHaveBeenCalledTimes(1);
  expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { locale: "he" } });
  expect(createFirstBudget).toHaveBeenCalledWith("user-1", { locale: "he", currency: "ILS" }, { startingOver: false, start: "wizard" });
  expect(jar.set).toHaveBeenCalledWith("budgetId", "new-budget", { path: "/" });
});

it("ends a start-over once the new Budget is made, and makes it their default", async () => {
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "user-1", startOverAt: new Date() } as never);
  await expect(startFirstBudget(form("en", "USD"))).rejects.toThrow("NEXT_REDIRECT /budget");
  expect(createFirstBudget).toHaveBeenCalledWith("user-1", { locale: "en", currency: "USD" }, { startingOver: true, start: "wizard" });
  expect(prisma.user.update).toHaveBeenLastCalledWith({
    where: { id: "user-1" },
    data: { startOverAt: null, defaultBudgetId: "new-budget" },
  });
});

it("makes a blank budget when the user picks a blank start", async () => {
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "user-1", startOverAt: null } as never);
  await expect(startFirstBudget(form("en", "USD", "blank"))).rejects.toThrow("NEXT_REDIRECT /budget");
  expect(createFirstBudget).toHaveBeenCalledWith("user-1", { locale: "en", currency: "USD" }, { startingOver: false, start: "blank" });
});

it("refuses a missing language or currency", async () => {
  await expect(startFirstBudget(form("xx", "USD"))).rejects.toThrow("locale is required");
  await expect(startFirstBudget(form("en", ""))).rejects.toThrow();
  expect(createFirstBudget).not.toHaveBeenCalled();
});
