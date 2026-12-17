import en from "@/i18n/messages/en.json";
import { API_ACCESS_LEVELS, connectedAppsFrom, parseApiAccess } from "@/lib/apiGrants";

jest.mock("@/lib/prisma", () => ({ prisma: {} }));

describe("parseApiAccess", () => {
  it("accepts the two access levels only", () => {
    expect(parseApiAccess("READ")).toBe("READ");
    expect(parseApiAccess("READ_WRITE")).toBe("READ_WRITE");
    expect(parseApiAccess("ADMIN")).toBeNull();
    expect(parseApiAccess(null)).toBeNull();
  });
});

describe("API access labels", () => {
  it("name every access level on the consent and Connected apps pages", () => {
    const levels = [...API_ACCESS_LEVELS].sort();
    expect(Object.keys(en.apiConsent.access).sort()).toEqual(levels);
    expect(Object.keys(en.apiConsent.accessHint).sort()).toEqual(levels);
    expect(Object.keys(en.connectedApps.access).sort()).toEqual(levels);
  });
});

describe("connectedAppsFrom", () => {
  const grant = (clientId: string, createdAt: string) => ({
    clientId,
    clientName: `App ${clientId}`,
    access: "READ" as const,
    createdAt: new Date(createdAt),
  });

  it("lists the app's grants newest first", () => {
    const apps = connectedAppsFrom([grant("a", "2026-12-01"), grant("b", "2026-12-10")], []);
    expect(apps.map((app) => app.clientId)).toEqual(["b", "a"]);
    expect(apps[0]).toEqual({
      clientId: "b",
      name: "App b",
      access: "READ",
      connectedAt: new Date("2026-12-10"),
    });
  });

  it("adds clients Supabase lists without a grant, with no access", () => {
    const apps = connectedAppsFrom(
      [grant("a", "2026-12-01")],
      [
        { client: { id: "a", name: "Supabase name" }, granted_at: "2026-12-01T00:00:00Z" },
        { client: { id: "z", name: "Orphan" }, granted_at: "2026-12-05T00:00:00Z" },
        { client: { id: "z", name: "Orphan" }, granted_at: "2026-12-05T00:00:00Z" },
      ],
    );
    expect(apps).toEqual([
      { clientId: "z", name: "Orphan", access: null, connectedAt: new Date("2026-12-05T00:00:00Z") },
      { clientId: "a", name: "App a", access: "READ", connectedAt: new Date("2026-12-01") },
    ]);
  });
});
