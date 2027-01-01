import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createBudgetFromTemplate } from "@/lib/budget";
import {
  BLANK_TEMPLATE_ID,
  createFirstBudget,
  FIRST_BUDGET_NAMES,
  FIRST_BUDGET_TEMPLATE_ID,
  firstBudgetDefaults,
  parseStartChoice,
} from "./firstBudget";

jest.mock("@/lib/prisma", () => ({
  prisma: { budget: { findFirst: jest.fn() }, $transaction: jest.fn() },
}));
jest.mock("@/lib/budget", () => ({ createBudgetFromTemplate: jest.fn() }));

const mockFindFirst = jest.mocked(prisma.budget.findFirst);
const mockTransaction = jest.mocked(prisma.$transaction);
const mockCreate = jest.mocked(createBudgetFromTemplate);

describe("firstBudgetDefaults", () => {
  it("suggests Hebrew and shekels for a Hebrew browser", () => {
    expect(firstBudgetDefaults({ acceptLanguage: "he-IL,he;q=0.9,en;q=0.8" })).toEqual({ locale: "he", currency: "ILS" });
    expect(firstBudgetDefaults({ acceptLanguage: "iw" })).toEqual({ locale: "he", currency: "ILS" });
  });

  it("suggests Hebrew and shekels for any language set in Israel", () => {
    expect(firstBudgetDefaults({ acceptLanguage: "en-IL,en;q=0.9" })).toEqual({ locale: "he", currency: "ILS" });
  });

  it("suggests English and dollars otherwise", () => {
    expect(firstBudgetDefaults({ acceptLanguage: "en-US,en;q=0.9" })).toEqual({ locale: "en", currency: "USD" });
    expect(firstBudgetDefaults({ acceptLanguage: "fr-FR" })).toEqual({ locale: "en", currency: "USD" });
    expect(firstBudgetDefaults({ acceptLanguage: null })).toEqual({ locale: "en", currency: "USD" });
  });

  it("lets a saved language win, and suggests shekels for Hebrew", () => {
    expect(firstBudgetDefaults({ acceptLanguage: "en-US", savedLocale: "he" })).toEqual({ locale: "he", currency: "ILS" });
    expect(firstBudgetDefaults({ acceptLanguage: "he-IL", savedLocale: "en" })).toEqual({ locale: "en", currency: "ILS" });
  });
});

describe("parseStartChoice", () => {
  it("reads blank, and takes anything else as the preselected wizard", () => {
    expect(parseStartChoice("blank")).toBe("blank");
    expect(parseStartChoice("wizard")).toBe("wizard");
    expect(parseStartChoice(null)).toBe("wizard");
    expect(parseStartChoice("other")).toBe("wizard");
  });
});

const txUpdate = jest.fn();
const tx = { budget: { update: txUpdate } };

describe("createFirstBudget", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.mockImplementation(((fn: (tx: unknown) => unknown) => fn(tx)) as never);
    txUpdate.mockImplementation((async ({ where }: { where: { id: string } }) => ({ id: where.id })) as never);
  });

  it("makes a budget on the first-budget template, named and seeded in the chosen language", async () => {
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new" } as never);

    await expect(createFirstBudget("user-1", { locale: "he", currency: "ILS" })).resolves.toEqual({ id: "new" });
    expect(mockCreate).toHaveBeenCalledWith(tx, {
      name: FIRST_BUDGET_NAMES.he,
      currency: "ILS",
      ownerId: "user-1",
      templateId: FIRST_BUDGET_TEMPLATE_ID,
      locale: "he",
    });
  });

  it("shows the Getting started checklist on the new budget", async () => {
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new" } as never);
    await createFirstBudget("user-1", { locale: "en", currency: "USD" });
    expect(txUpdate).toHaveBeenCalledWith({ where: { id: "new" }, data: { gettingStartedHiddenAt: null } });
  });

  it("makes a blank start on the blank template, with the checklist left hidden", async () => {
    mockFindFirst.mockResolvedValue(null);
    mockCreate.mockResolvedValue({ id: "new" } as never);

    await expect(createFirstBudget("user-1", { locale: "en", currency: "USD" }, { start: "blank" })).resolves.toEqual({
      id: "new",
    });
    expect(mockCreate).toHaveBeenCalledWith(tx, {
      name: FIRST_BUDGET_NAMES.en,
      currency: "USD",
      ownerId: "user-1",
      templateId: BLANK_TEMPLATE_ID,
      locale: "en",
    });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("makes nothing when the User can already reach a budget", async () => {
    mockFindFirst.mockResolvedValue({ id: "existing" } as never);
    await expect(createFirstBudget("user-1", { locale: "en", currency: "USD" })).resolves.toEqual({ id: "existing" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("uses the budget a racing submit just made", async () => {
    mockFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "raced" } as never);
    mockTransaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" }) as never,
    );
    await expect(createFirstBudget("user-1", { locale: "en", currency: "USD" })).resolves.toEqual({ id: "raced" });
  });

  it("refuses an unknown currency", async () => {
    await expect(createFirstBudget("user-1", { locale: "en", currency: "XYZ" })).rejects.toThrow("Unknown currency");
  });
});
