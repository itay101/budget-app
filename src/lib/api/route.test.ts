import { authenticateApiRequest } from "@/lib/api/bearer";
import { badRequest, notFound, unauthorized } from "@/lib/api/errors";
import { apiErrorResponse, apiGet, serverKnowledge } from "@/lib/api/route";
import { UserError } from "@/lib/userError";

jest.mock("@/lib/api/bearer", () => ({ authenticateApiRequest: jest.fn() }));

const mockAuthenticate = jest.mocked(authenticateApiRequest);
const caller = { user: { id: "user-1" }, grant: { clientId: "client-1" } } as never;

beforeEach(() => {
  mockAuthenticate.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe("apiErrorResponse", () => {
  it("answers an ApiError with its status and YNAB's error body", async () => {
    const response = apiErrorResponse(badRequest("since_date must be a date"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { id: "400", name: "bad_request", detail: "since_date must be a date" },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("answers a refused budget the same as a missing one", async () => {
    const response = apiErrorResponse(new UserError("budgetNotFound"));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(notFound().toBody());
  });

  it("says how to authenticate on a 401", async () => {
    const response = apiErrorResponse(unauthorized());
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe('Bearer realm="api"');
  });

  it("hides anything unexpected behind a 500", async () => {
    const response = apiErrorResponse(new Error("database password is hunter2"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("hunter2");
  });
});

describe("apiGet", () => {
  it("authenticates, then wraps the handler's result in data", async () => {
    mockAuthenticate.mockResolvedValue(caller);
    const handler = jest.fn().mockResolvedValue({ plans: [] });
    const GET = apiGet<{ planId: string }>(handler);

    const response = await GET(new Request("https://app.example/api/v1/plans/p1?type=unapproved"), {
      params: Promise.resolve({ planId: "p1" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { plans: [] } });
    const args = handler.mock.calls[0][0];
    expect(args.caller).toBe(caller);
    expect(args.params).toEqual({ planId: "p1" });
    expect(args.searchParams.get("type")).toBe("unapproved");
  });

  it("never runs the handler when authentication fails", async () => {
    mockAuthenticate.mockRejectedValue(unauthorized());
    const handler = jest.fn();
    const response = await apiGet(handler)(new Request("https://app.example/api/v1/user"), {
      params: Promise.resolve({}),
    });
    expect(response.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("turns the handler's errors into error responses", async () => {
    mockAuthenticate.mockResolvedValue(caller);
    const response = await apiGet(async () => {
      throw notFound();
    })(new Request("https://app.example/api/v1/plans/x"), { params: Promise.resolve({}) });
    expect(response.status).toBe(404);
  });
});

describe("serverKnowledge", () => {
  it("is the request time in milliseconds", () => {
    expect(serverKnowledge(new Date("2026-12-17T00:00:00Z"))).toBe(Date.UTC(2026, 11, 17));
  });
});
