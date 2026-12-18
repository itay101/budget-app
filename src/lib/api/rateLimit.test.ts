import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api/errors";
import {
  API_REQUESTS_PER_HOUR,
  countApiRequest,
  secondsUntilNextWindow,
  windowStartOf,
} from "@/lib/api/rateLimit";

jest.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: jest.fn(), apiRequestWindow: { deleteMany: jest.fn() } },
}));

const mockQueryRaw = jest.mocked(prisma.$queryRaw);
const mockDeleteMany = jest.mocked(prisma.apiRequestWindow.deleteMany);

const now = new Date("2026-12-18T10:45:30.500Z");

beforeEach(() => {
  mockQueryRaw.mockReset();
  mockDeleteMany.mockReset();
});

describe("the hourly window", () => {
  it("starts on the clock hour", () => {
    expect(windowStartOf(now)).toEqual(new Date("2026-12-18T10:00:00Z"));
    expect(windowStartOf(new Date("2026-12-18T11:00:00Z"))).toEqual(new Date("2026-12-18T11:00:00Z"));
  });

  it("counts the seconds to the next hour, at least one", () => {
    expect(secondsUntilNextWindow(now)).toBe(14 * 60 + 30);
    expect(secondsUntilNextWindow(new Date("2026-12-18T10:59:59.900Z"))).toBe(1);
  });
});

describe("countApiRequest", () => {
  it("counts the request in the grant's current hour", async () => {
    mockQueryRaw.mockResolvedValue([{ count: 2 }] as never);
    await countApiRequest("grant-1", now);

    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    const [sql, ...values] = mockQueryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(sql.join("?")).toMatch(/ON CONFLICT \("grantId", "windowStart"\)/);
    expect(values).toEqual(["grant-1", new Date("2026-12-18T10:00:00Z")]);
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  it("deletes the grant's older hours on an hour's first request", async () => {
    mockQueryRaw.mockResolvedValue([{ count: 1 }] as never);
    await countApiRequest("grant-1", now);

    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { grantId: "grant-1", windowStart: { lt: new Date("2026-12-18T10:00:00Z") } },
    });
  });

  it("lets the 200th request through and refuses the 201st with a 429", async () => {
    mockQueryRaw.mockResolvedValueOnce([{ count: API_REQUESTS_PER_HOUR }] as never);
    await expect(countApiRequest("grant-1", now)).resolves.toBeUndefined();

    mockQueryRaw.mockResolvedValueOnce([{ count: API_REQUESTS_PER_HOUR + 1 }] as never);
    const refused = await countApiRequest("grant-1", now).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ status: 429, errorName: "too_many_requests", retryAfterSeconds: 870 });
  });

  it("reads a count that comes back as a bigint", async () => {
    mockQueryRaw.mockResolvedValue([{ count: BigInt(API_REQUESTS_PER_HOUR + 1) }] as never);
    await expect(countApiRequest("grant-1", now)).rejects.toMatchObject({ status: 429 });
  });
});
