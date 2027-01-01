import { accountNumberIn, statementAccount, suggestedBankName } from "./statementBank";

// Made-up names and numbers: no real statement goes in this public repo (#336).
describe("accountNumberIn", () => {
  it("keeps the branch and account of a bank-branch-account number", () => {
    expect(accountNumberIn("חשבון 12-612-123456")).toBe("612-123456");
    expect(accountNumberIn("Account 12/612/123456")).toBe("612-123456");
  });

  it("reads a branch-account number, or a number after the word for account", () => {
    expect(accountNumberIn("תנועות בחשבון 612-123456")).toBe("612-123456");
    expect(accountNumberIn("מספר חשבון: 7654321")).toBe("7654321");
    expect(accountNumberIn("Account no. 7654321")).toBe("7654321");
  });

  it("doesn't read a date or a short number as an account", () => {
    expect(accountNumberIn("תנועות מ-01/10/2026 עד 31/12/2026")).toBeNull();
    expect(accountNumberIn("2026-10-01")).toBeNull();
    expect(accountNumberIn("page 3")).toBeNull();
  });
});

describe("statementAccount", () => {
  it("finds the bank and number in the file name and the lines above the header", () => {
    const preamble = [["בנק הפועלים", ""], ["מספר חשבון: 12-612-123456", ""]];
    expect(statementAccount("transactions.xlsx", preamble)).toEqual({ bankId: "hapoalim", number: "612-123456" });
    expect(statementAccount("Leumi 612-123456.csv", [])).toEqual({ bankId: "leumi", number: "612-123456" });
  });

  it("reads the bank from its code when the file shows only a bank-branch-account number", () => {
    expect(statementAccount("transactions.xlsx", [["מספר חשבון: 12-612-123456"]])).toEqual({ bankId: "hapoalim", number: "612-123456" });
    expect(statementAccount("export.csv", [["Account 10-800-5551234"]])).toEqual({ bankId: "leumi", number: "800-5551234" });
  });

  it("doesn't take a Leumi Card line for Bank Leumi", () => {
    expect(statementAccount("לאומי קארד.csv", []).bankId).toBeNull();
  });

  it("finds nothing in a plain file", () => {
    expect(statementAccount("statement.csv", [])).toEqual({ bankId: null, number: null });
  });
});

describe("suggestedBankName", () => {
  it("names the account after its bank and number, in the reader's language", () => {
    const account = { bankId: "hapoalim", number: "612-123456" };
    expect(suggestedBankName(account, "en", "Checking")).toBe("Bank Hapoalim - 612-123456");
    expect(suggestedBankName(account, "he", "עו״ש")).toBe("בנק הפועלים - 612-123456");
  });

  it("falls back to the plain name where the file names no bank", () => {
    expect(suggestedBankName({ bankId: null, number: "612-123456" }, "en", "Checking")).toBe("Checking - 612-123456");
    expect(suggestedBankName({ bankId: "discount", number: null }, "en", "Checking")).toBe("Discount Bank");
    expect(suggestedBankName({ bankId: null, number: null }, "en", "Checking")).toBe("Checking");
  });
});
