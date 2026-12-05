import { describe, expect, test } from "bun:test";
import { MCP_SERVERS } from "../data/mcp_servers_data.js";
import { createProxy } from "../server/proxy.js";
import { allowAll, serve } from "./helpers.js";

describe("registry data", () => {
  test("ids are unique and entries are well-formed", () => {
    const ids = MCP_SERVERS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of MCP_SERVERS) {
      expect(s.name).toBeTruthy();
      expect(s.description.length).toBeGreaterThan(20);
      expect(["http", "sse", "stdio"]).toContain(s.transport);
      expect(["none", "bearer", "apikey", "basic"]).toContain(s.auth);
      expect(s.url.startsWith("https://") || s.url === "builtin://protomcp").toBe(true);
    }
  });
});

describe("streams are requested uncompressed", () => {
  test("proxy sends Accept-Encoding: identity (compressed SSE gets buffered by some CDNs)", async () => {
    let seen = "";
    const srv = serve((req) => {
      seen = req.headers.get("accept-encoding") ?? "";
      return new Response("{}", { headers: { "content-type": "application/json" } });
    });
    await createProxy({ validateUrl: allowAll })({ url: srv.url, body: { jsonrpc: "2.0", id: 1, method: "x" } });
    srv.stop();
    expect(seen).toBe("identity");
  });
});
