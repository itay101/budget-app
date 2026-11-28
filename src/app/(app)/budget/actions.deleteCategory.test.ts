import { deleteCategory, getDeleteCategoryPreview } from "@/app/(app)/budget/actions";
import { requireCategoryAccess } from "@/lib/authorization";
import {
  DELETE_NEEDS_REPLACEMENT,
  PAYMENT_CATEGORY_DELETE,
  deleteCategoryInTx,
  previewDeleteCategory,
} from "@/lib/deleteCategory";
import { prisma } from "@/lib/prisma";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireCategoryAccess: jest.fn(),
  requireCategoryGroupAccess: jest.fn(),
}));
jest.mock("@/lib/deleteCategory", () => {
  const actual = jest.requireActual("@/lib/deleteCategory");
  return {
    ...actual,
    deleteCategoryInTx: jest.fn(),
    previewDeleteCategory: jest.fn(),
  };
});
jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
  },
}));

const access = (
  over: Partial<{
    systemKind: string | null;
    paymentForAccountId: string | null;
    budgetId: string;
  }> = {},
) =>
  ({
    user: { id: "user-1" },
    budgetId: "budget-1",
    systemKind: null,
    paymentForAccountId: null,
    ...over,
  }) as never;

function form(categoryId: string, replacementCategoryId?: string) {
  const formData = new FormData();
  formData.set("categoryId", categoryId);
  if (replacementCategoryId) formData.set("replacementCategoryId", replacementCategoryId);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireCategoryAccess).mockResolvedValue(access());
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) =>
    fn({})) as never);
  jest.mocked(deleteCategoryInTx).mockResolvedValue(undefined);
  jest.mocked(previewDeleteCategory).mockResolvedValue({
    categoryId: "food",
    name: "Food",
    transactionCount: 0,
    assignedMilliunits: 0,
    assignedMonthCount: 0,
  });
});

describe("getDeleteCategoryPreview", () => {
  it("refuses Payment Categories before loading numbers", async () => {
    jest.mocked(requireCategoryAccess).mockResolvedValue(access({ paymentForAccountId: "visa" }));
    await expect(getDeleteCategoryPreview("visa-pay")).rejects.toThrow(PAYMENT_CATEGORY_DELETE);
    expect(previewDeleteCategory).not.toHaveBeenCalled();
  });

  it("refuses Inflow: Ready to Assign", async () => {
    jest.mocked(requireCategoryAccess).mockResolvedValue(access({ systemKind: "READY_TO_ASSIGN" }));
    await expect(getDeleteCategoryPreview("rta")).rejects.toThrow(
      "Inflow: Ready to Assign can't be changed",
    );
  });
});

describe("deleteCategory", () => {
  it("refuses Payment Categories before opening a transaction", async () => {
    jest.mocked(requireCategoryAccess).mockResolvedValue(access({ paymentForAccountId: "visa" }));
    await expect(deleteCategory(form("visa-pay"))).rejects.toThrow(PAYMENT_CATEGORY_DELETE);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("passes a null replacement through to the domain delete", async () => {
    await deleteCategory(form("food"));
    expect(deleteCategoryInTx).toHaveBeenCalledWith(
      {},
      {
        budgetId: "budget-1",
        actorId: "user-1",
        categoryId: "food",
        replacementCategoryId: null,
      },
    );
  });

  it("passes the replacement id when provided", async () => {
    await deleteCategory(form("food", "rent"));
    expect(deleteCategoryInTx).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        categoryId: "food",
        replacementCategoryId: "rent",
      }),
    );
  });

  it("surfaces the domain refusal when transactions appear without a replacement", async () => {
    jest.mocked(deleteCategoryInTx).mockRejectedValue(new Error(DELETE_NEEDS_REPLACEMENT));
    await expect(deleteCategory(form("food"))).rejects.toThrow(DELETE_NEEDS_REPLACEMENT);
  });
});
