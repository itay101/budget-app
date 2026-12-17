import { apiClientIdOf, decodeJwtPayload, isApiClientToken } from "@/lib/api/tokenClaims";

/** An unsigned JWT with the given payload: these helpers never check the
 * signature, Supabase does that (see bearer.ts). */
function jwt(payload: unknown): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode(payload)}.sig`;
}

describe("decodeJwtPayload", () => {
  it("reads the payload of a three-part token", () => {
    expect(decodeJwtPayload(jwt({ sub: "u1", client_id: "c1" }))).toEqual({ sub: "u1", client_id: "c1" });
  });

  it("returns null for anything that isn't a JWT with an object payload", () => {
    expect(decodeJwtPayload("not-a-token")).toBeNull();
    expect(decodeJwtPayload("a.b")).toBeNull();
    expect(decodeJwtPayload("a.%%%.c")).toBeNull();
    expect(decodeJwtPayload(jwt([1, 2]))).toBeNull();
    expect(decodeJwtPayload(jwt("text"))).toBeNull();
  });
});

describe("apiClientIdOf", () => {
  it("returns the client_id claim", () => {
    expect(apiClientIdOf({ client_id: "c1" })).toBe("c1");
  });

  it("returns null for a browser sign-in, which has no client_id", () => {
    expect(apiClientIdOf({ sub: "u1" })).toBeNull();
    expect(apiClientIdOf({ client_id: "  " })).toBeNull();
    expect(apiClientIdOf({ client_id: 7 })).toBeNull();
    expect(apiClientIdOf(null)).toBeNull();
    expect(apiClientIdOf(undefined)).toBeNull();
  });
});

describe("isApiClientToken", () => {
  it("is true only for a token issued to an API Client", () => {
    expect(isApiClientToken(jwt({ sub: "u1", client_id: "c1" }))).toBe(true);
    expect(isApiClientToken(jwt({ sub: "u1" }))).toBe(false);
    expect(isApiClientToken("garbage")).toBe(false);
    expect(isApiClientToken(null)).toBe(false);
    expect(isApiClientToken(undefined)).toBe(false);
  });
});
