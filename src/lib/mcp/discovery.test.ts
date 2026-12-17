import {
  MCP_PATH,
  RESOURCE_METADATA_PATH,
  mcpWwwAuthenticate,
  protectedResourceMetadata,
  requestOrigin,
  supabaseIssuer,
} from "@/lib/mcp/discovery";

describe("supabaseIssuer", () => {
  it("is the project's Auth path", () => {
    expect(supabaseIssuer("https://abc.supabase.co")).toBe("https://abc.supabase.co/auth/v1");
  });

  it("ignores a trailing slash", () => {
    expect(supabaseIssuer("https://abc.supabase.co/")).toBe("https://abc.supabase.co/auth/v1");
  });
});

describe("requestOrigin", () => {
  it("keeps the scheme, host and port the client used", () => {
    expect(requestOrigin("https://app.example.com/api/mcp?x=1")).toBe("https://app.example.com");
    expect(requestOrigin("http://localhost:3000/api/mcp")).toBe("http://localhost:3000");
  });
});

describe("protectedResourceMetadata", () => {
  it("names the MCP URL as the resource and Supabase as its only authorization server", () => {
    expect(protectedResourceMetadata("https://app.example.com", "https://abc.supabase.co")).toEqual({
      resource: "https://app.example.com/api/mcp",
      authorization_servers: ["https://abc.supabase.co/auth/v1"],
      scopes_supported: ["openid", "email"],
      bearer_methods_supported: ["header"],
      resource_name: "Budget App",
    });
  });
});

describe("mcpWwwAuthenticate", () => {
  it("points at the metadata document under the well-known path", () => {
    expect(RESOURCE_METADATA_PATH).toBe(`/.well-known/oauth-protected-resource${MCP_PATH}`);
    expect(mcpWwwAuthenticate("https://app.example.com")).toBe(
      'Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource/api/mcp", scope="openid email"',
    );
  });
});
