import { authenticateApiRequest } from "@/lib/api/bearer";
import { currentApiClient } from "@/lib/api/clientContext";
import { badRequest, notFound, tooManyRequests, unauthorized } from "@/lib/api/errors";
import { apiErrorResponse, apiGet, apiWrite, serverKnowledge } from "@/lib/api/route";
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

  it("says when to try again on a 429", async () => {
    const response = apiErrorResponse(tooManyRequests(870));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("870");
    expect((await response.json()).error.name).toBe("too_many_requests");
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

describe("apiWrite", () => {
  const writer = {
    user: { id: "user-1" },
    grant: { clientId: "client-1", clientName: "Claude", access: "READ_WRITE" },
  } as never;
  const reader = {
    user: { id: "user-1" },
    grant: { clientId: "client-1", clientName: "Claude", access: "READ" },
  } as never;

  function post(body: string | null, method = "POST"): Request {
    return new Request("https://app.example/api/v1/plans/p1/transactions", {
      method,
      ...(body === null ? {} : { body }),
    });
  }
  const context = { params: Promise.resolve({ planId: "p1" }) };

  it("runs the handler with the parsed body and the app's name, and answers its status", async () => {
    mockAuthenticate.mockResolvedValue(writer);
    let clientDuringWrite: string | undefined;
    const handler = jest.fn(async () => {
      clientDuringWrite = currentApiClient();
      return { status: 201, data: { transaction_ids: ["t1"] } };
    });

    const response = await apiWrite<{ planId: string }>(handler)(post('{"transaction":{}}'), context);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { transaction_ids: ["t1"] } });
    expect(handler.mock.calls[0]).toEqual([
      { caller: writer, params: { planId: "p1" }, body: { transaction: {} } },
    ]);
    expect(clientDuringWrite).toBe("Claude");
    expect(currentApiClient()).toBeUndefined();
  });

  it("refuses a read-only grant with 403 before reading anything", async () => {
    mockAuthenticate.mockResolvedValue(reader);
    const handler = jest.fn();
    const response = await apiWrite<{ planId: string }>(handler)(post("{}"), context);

    expect(response.status).toBe(403);
    expect((await response.json()).error).toMatchObject({ id: "403.3", name: "unauthorized_scope" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("answers 400 for a missing or broken JSON body", async () => {
    mockAuthenticate.mockResolvedValue(writer);
    const handler = jest.fn();
    expect((await apiWrite<{ planId: string }>(handler)(post(null), context)).status).toBe(400);
    expect((await apiWrite<{ planId: string }>(handler)(post("{not json"), context)).status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it("reads no body for a DELETE", async () => {
    mockAuthenticate.mockResolvedValue(writer);
    const handler = jest.fn().mockResolvedValue({ data: { transaction: { deleted: true } } });
    const response = await apiWrite<{ planId: string }>(handler)(post(null, "DELETE"), context);
    expect(response.status).toBe(200);
    expect(handler.mock.calls[0][0].body).toBeUndefined();
  });

  it("answers the app's refusals as 404 or 400 with their English text", async () => {
    mockAuthenticate.mockResolvedValue(writer);
    const missing = await apiWrite<{ planId: string }>(async () => {
      throw new UserError("categoryNotFound");
    })(post("{}"), context);
    expect(missing.status).toBe(404);

    const refused = await apiWrite<{ planId: string }>(async () => {
      throw new UserError("splitNeedsTwoLines");
    })(post("{}"), context);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.detail).toBe(new UserError("splitNeedsTwoLines").message);
  });

  it("passes on the rate limit's 429", async () => {
    mockAuthenticate.mockRejectedValue(tooManyRequests(60));
    const response = await apiWrite<{ planId: string }>(jest.fn())(post("{}"), context);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
  });
});

describe("serverKnowledge", () => {
  it("is the request time in milliseconds", () => {
    expect(serverKnowledge(new Date("2026-12-17T00:00:00Z"))).toBe(Date.UTC(2026, 11, 17));
  });
});
