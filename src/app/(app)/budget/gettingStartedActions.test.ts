import { prisma } from "@/lib/prisma";
import { requireBudgetAccess, requireBudgetOwnership } from "@/lib/authorization";
import { hideGettingStarted } from "@/lib/gettingStarted";
import { hideGettingStartedAction, updateBudgetSetup } from "./gettingStartedActions";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
const cookieSet = jest.fn();
jest.mock("next/headers", () => ({ cookies: jest.fn(async () => ({ set: cookieSet })) }));
jest.mock("@/lib/authorization", () => ({ requireBudgetAccess: jest.fn(), requireBudgetOwnership: jest.fn() }));
jest.mock("@/lib/gettingStarted", () => ({ hideGettingStarted: jest.fn() }));
jest.mock("@/lib/audit", () => ({
  auditedUpdate: jest.fn(({ apply }: { apply: () => unknown }) => apply()),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { count: jest.fn() },
    budget: { findFirst: jest.fn(), update: jest.fn() },
    user: { update: jest.fn() },
    $transaction: jest.fn((fn: (tx: unknown) => unknown) =>
      fn({ budget: { update: jest.requireMock("@/lib/prisma").prisma.budget.update } }),
    ),
  },
}));

const user = { id: "user-1", locale: "en" };
const budget = { id: "budget-1", name: "My budget", currency: "USD" };

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireBudgetOwnership).mockResolvedValue({ user, budget } as never);
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user, budget } as never);
  jest.mocked(prisma.account.count).mockResolvedValue(0);
  jest.mocked(prisma.budget.findFirst).mockResolvedValue(null);
});

describe("hideGettingStartedAction", () => {
  it("hides the checklist on a budget the person can reach", async () => {
    await hideGettingStartedAction(form({ budgetId: "budget-1" }));
    expect(requireBudgetAccess).toHaveBeenCalledWith("budget-1");
    expect(hideGettingStarted).toHaveBeenCalledWith("budget-1");
  });
});

describe("updateBudgetSetup", () => {
  it("renames the budget and changes its currency while it has no accounts", async () => {
    await updateBudgetSetup(form({ budgetId: "budget-1", name: "Home", currency: "ils", locale: "en" }));
    expect(prisma.budget.update).toHaveBeenCalledWith({
      where: { id: "budget-1" },
      data: { name: "Home", currency: "ILS" },
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("refuses a new currency once the budget has an account", async () => {
    jest.mocked(prisma.account.count).mockResolvedValue(1);
    await expect(
      updateBudgetSetup(form({ budgetId: "budget-1", name: "My budget", currency: "ILS", locale: "en" })),
    ).rejects.toMatchObject({ key: "currencyLockedByAccounts" });
    expect(prisma.budget.update).not.toHaveBeenCalled();
  });

  it("refuses a currency another of the owner's budgets uses", async () => {
    jest.mocked(prisma.budget.findFirst).mockResolvedValue({ name: "Shekels" } as never);
    await expect(
      updateBudgetSetup(form({ budgetId: "budget-1", name: "My budget", currency: "ILS", locale: "en" })),
    ).rejects.toMatchObject({ key: "currencyInUse" });
  });

  it("keeps the same currency even with accounts, and saves the person's language", async () => {
    jest.mocked(prisma.account.count).mockResolvedValue(3);
    await updateBudgetSetup(form({ budgetId: "budget-1", name: "My budget", currency: "USD", locale: "he" }));
    expect(prisma.budget.update).not.toHaveBeenCalled();
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { locale: "he" } });
    expect(cookieSet).toHaveBeenCalledWith("NEXT_LOCALE", "he", expect.anything());
  });

  it("needs a name", async () => {
    await expect(
      updateBudgetSetup(form({ budgetId: "budget-1", name: " ", currency: "USD", locale: "en" })),
    ).rejects.toMatchObject({ key: "budgetNameRequired" });
  });
});
