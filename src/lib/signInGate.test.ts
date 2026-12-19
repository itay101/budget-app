import { isAllowedToSignIn, isUnknownEmailRefusal } from "@/lib/signInGate";

const nobody = { invitedAt: null, hasPendingInvite: false, hasMembership: false };

describe("isAllowedToSignIn", () => {
  it("refuses someone nobody invited", () => {
    expect(isAllowedToSignIn(nobody)).toBe(false);
    expect(isAllowedToSignIn({ ...nobody, invitedAt: undefined })).toBe(false);
    expect(isAllowedToSignIn({ ...nobody, invitedAt: "" })).toBe(false);
  });

  it("lets in someone Supabase invited", () => {
    expect(isAllowedToSignIn({ ...nobody, invitedAt: "2026-09-13T17:57:46Z" })).toBe(true);
  });

  it("lets in someone with a waiting Invite", () => {
    expect(isAllowedToSignIn({ ...nobody, hasPendingInvite: true })).toBe(true);
  });

  it("lets in a collaborator", () => {
    expect(isAllowedToSignIn({ ...nobody, hasMembership: true })).toBe(true);
  });
});

describe("isUnknownEmailRefusal", () => {
  it("recognises Supabase's refusal to make an account", () => {
    expect(isUnknownEmailRefusal({ code: "otp_disabled", message: "Signups not allowed for otp" })).toBe(true);
    expect(isUnknownEmailRefusal({ message: "Signups not allowed for otp" })).toBe(true);
  });

  it("leaves other errors alone", () => {
    expect(isUnknownEmailRefusal({ code: "over_email_send_rate_limit", message: "email rate limit exceeded" })).toBe(false);
  });
});
