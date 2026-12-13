import { UserError } from "@/lib/userError";
import { browserErrorMessage, readUserError, userErrorDigest } from "@/lib/userErrorInfo";

describe("UserError (#199)", () => {
  it("keeps the English message for logs and tests", () => {
    expect(new UserError("budgetNameRequired").message).toBe("Budget name is required");
  });

  it("fills its arguments into the English message", () => {
    const err = new UserError("budgetExists", { currency: "ILS" });
    expect(err.message).toContain("ILS");
    expect(err.message).not.toContain("{currency}");
  });

  it("carries its key and values in the digest, which production sends the browser", () => {
    const err = new UserError("scheduleTooFarAhead", { years: 5 });
    // What the browser gets: a fresh Error with only the digest set.
    const received = Object.assign(new Error("message omitted"), { digest: err.digest });
    expect(readUserError(received)).toEqual({ key: "scheduleTooFarAhead", values: { years: 5 } });
  });

  it("builds the same error from a validator's answer", () => {
    const err = UserError.from({ key: "splitNeedsTwoLines" });
    expect(err).toBeInstanceOf(UserError);
    expect(err.key).toBe("splitNeedsTwoLines");
    expect(err.digest).toBe(userErrorDigest({ key: "splitNeedsTwoLines" }));
  });
});

describe("readUserError", () => {
  it("reads a { key, values } an action returned inline", () => {
    expect(readUserError({ key: "emailRequired" })).toEqual({ key: "emailRequired" });
  });

  it("returns null for any other error", () => {
    expect(readUserError(new Error("boom"))).toBeNull();
    expect(readUserError(Object.assign(new Error("x"), { digest: "NEXT_REDIRECT;push;/" }))).toBeNull();
    expect(readUserError(Object.assign(new Error("x"), { digest: "USER_ERROR:{not json" }))).toBeNull();
    expect(readUserError(Object.assign(new Error("x"), { digest: 'USER_ERROR:{"nokey":1}' }))).toBeNull();
    expect(readUserError("a string")).toBeNull();
    expect(readUserError(null)).toBeNull();
  });
});

describe("browserErrorMessage", () => {
  it("keeps the message of an error thrown in the browser", () => {
    expect(browserErrorMessage(new Error("Network down"))).toBe("Network down");
  });

  it("ignores server errors, empty messages and non-errors", () => {
    expect(browserErrorMessage(Object.assign(new Error("omitted"), { digest: "123" }))).toBeNull();
    expect(browserErrorMessage(new Error(""))).toBeNull();
    expect(browserErrorMessage("boom")).toBeNull();
  });
});
