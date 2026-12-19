import { isAppAdminEmail } from "./appAdmin";

describe("isAppAdminEmail", () => {
  it("matches an email listed in the setting, ignoring case and spaces", () => {
    expect(isAppAdminEmail("Owner@Example.com", " other@example.com , owner@example.com")).toBe(true);
  });

  it("refuses an email that isn't listed", () => {
    expect(isAppAdminEmail("someone@example.com", "owner@example.com")).toBe(false);
  });

  it("refuses everyone when the setting is missing or empty", () => {
    expect(isAppAdminEmail("owner@example.com", undefined)).toBe(false);
    expect(isAppAdminEmail("owner@example.com", "")).toBe(false);
    expect(isAppAdminEmail("", " , ")).toBe(false);
  });

  it("refuses a missing email", () => {
    expect(isAppAdminEmail(null, "owner@example.com")).toBe(false);
  });
});
