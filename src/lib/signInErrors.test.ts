import en from "@/i18n/messages/en.json";
import he from "@/i18n/messages/he.json";
import { SIGN_IN_ERRORS, signInErrorKey } from "./signInErrors";

describe("signInErrorKey", () => {
  it("maps each known code to its translation key", () => {
    expect(signInErrorKey("invite-only")).toBe("inviteOnly");
    expect(signInErrorKey("link-expired")).toBe("linkExpired");
  });

  it("ignores any other text, so a crafted link shows nothing", () => {
    expect(signInErrorKey("Your account is locked, call 555-0100")).toBeUndefined();
    expect(signInErrorKey("toString")).toBeUndefined();
    expect(signInErrorKey("__proto__")).toBeUndefined();
    expect(signInErrorKey("")).toBeUndefined();
    expect(signInErrorKey(undefined)).toBeUndefined();
  });

  it("has a message for every code in both languages", () => {
    for (const key of Object.values(SIGN_IN_ERRORS)) {
      expect(en.signIn.errors[key]).toEqual(expect.any(String));
      expect(he.signIn.errors[key]).toEqual(expect.any(String));
    }
  });
});
