import { toScheduledRow } from "@/lib/scheduledView";

jest.mock("@/lib/prisma", () => ({ prisma: {} }));

const transfer = {
  id: "s-1",
  nextDate: new Date("2026-12-10T00:00:00Z"),
  frequency: "MONTHLY" as const,
  categoryId: null,
  memo: "Savings",
  amount: -100_000,
  payee: null,
  account: { id: "checking", name: "Checking" },
  transferAccount: { id: "savings", name: "Savings" },
};

describe("toScheduledRow (#243)", () => {
  it("shows a Transfer schedule as-is in the account it belongs to", () => {
    expect(toScheduledRow(transfer, "checking")).toMatchObject({
      nextDate: "2026-12-10",
      payeeName: "Transfer: Savings",
      amount: -100_000,
      accountName: "Checking",
      mirrored: false,
    });
  });

  it("mirrors it in the target account: amount negated, labelled with the source", () => {
    expect(toScheduledRow(transfer, "savings")).toMatchObject({
      payeeName: "Transfer: Checking",
      amount: 100_000,
      accountName: "Savings",
      ownerAccountName: "Checking",
      mirrored: true,
    });
  });

  it("shows it from its own account on /accounts/all", () => {
    expect(toScheduledRow(transfer)).toMatchObject({ amount: -100_000, mirrored: false });
  });

  it("uses the payee name and blanks for an ordinary schedule", () => {
    expect(
      toScheduledRow({ ...transfer, transferAccount: null, payee: { name: "Gym" }, memo: null }, "checking"),
    ).toMatchObject({ payeeName: "Gym", categoryId: "", memo: "" });
  });
});
