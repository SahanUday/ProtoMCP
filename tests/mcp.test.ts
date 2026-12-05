import { afterAll, describe, expect, test } from "bun:test";
import { handleMcpRequest } from "../server/mcp-server.js";
import { createProxy } from "../server/proxy.js";
import { resetRateLimits } from "../server/ratelimit.js";
import api from "../api/mcp.js";
import proxyApi from "../api/proxy.js";
import llmApi from "../api/llm.js";
import health from "../api/health.js";
import { allowAll, serve } from "./helpers.js";

const stoppers: Array<() => void> = [];
afterAll(() => stoppers.forEach((s) => s()));

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify(body) });
const INIT = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } } };

describe("/mcp server", () => {
  test("initialize advertises tools, prompts and resources", async () => {
    const res = await handleMcpRequest(post(INIT));
    expect(res.status).toBe(200);
    const j: any = await res.json();
    expect(j.result.serverInfo.name).toBe("protomcp");
    expect(Object.keys(j.result.capabilities)).toEqual(expect.arrayContaining(["tools", "prompts", "resources"]));
  });

  test("tools/list exposes the three tools", async () => {
    const j: any = await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 2, method: "tools/list" }))).json();
    expect(j.result.tools.map((t: any) => t.name).sort()).toEqual(["about_protomcp", "list_registry", "probe_server"]);
    for (const t of j.result.tools) expect(t.description.length).toBeGreaterThan(20);
    for (const t of j.result.tools) expect(t.annotations.readOnlyHint).toBe(true);
  });

  test("about_protomcp describes the product and canonical URL", async () => {
    const j: any = await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "about_protomcp", arguments: {} } }))).json();
    const about = JSON.parse(j.result.content[0].text);
    expect(about.name).toBe("ProtoMCP");
    expect(about.url).toBe("https://protomcp.sahanuday.work");
    expect(about.summary).toContain("MCP");
  });

  test("list_registry filters", async () => {
    const call = async (args: object) => JSON.parse(((await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_registry", arguments: args } }))).json()) as any).result.content[0].text);
    const all = await call({});
    expect(all.count).toBeGreaterThanOrEqual(10);
    expect(all.servers.some((s: any) => s.id === "protomcp")).toBe(false);
    const sse = await call({ transport: "sse" });
    expect(sse.servers.every((s: any) => s.transport === "sse")).toBe(true);
    const q = await call({ query: "cloudflare" });
    expect(q.count).toBeGreaterThanOrEqual(1);
  });

  test("probe_server inspects a real (mock) MCP server", async () => {
    const target = serve(async (req) => {
      const b: any = await req.json();
      const out = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result }), { headers: { "content-type": "application/json", "mcp-session-id": "s" } });
      if (b.method === "initialize") return out({ protocolVersion: "2025-03-26", serverInfo: { name: "target", version: "9" }, capabilities: { tools: {}, resources: {} } });
      if (b.method === "tools/list") return out({ tools: [{ name: "ping", description: "pong" }] });
      if (b.method === "resources/list") return out({ resources: [{ uri: "file:///a", name: "a" }] });
      return new Response(null, { status: 202 });
    });
    stoppers.push(target.stop);
    const proxy = createProxy({ validateUrl: allowAll });
    const j: any = await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "probe_server", arguments: { url: `${target.url}/mcp` } } }), proxy)).json();
    const out = JSON.parse(j.result.content[0].text);
    expect(out).toMatchObject({ reachable: true, initialized: true, serverInfo: { name: "target" } });
    expect(out.tools.items[0].name).toBe("ping");
    expect(out.resources.count).toBe(1);
    expect(out.prompts).toBeUndefined();
  });

  test("probe_server refuses private targets", async () => {
    const j: any = await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "probe_server", arguments: { url: "http://169.254.169.254/" } } }))).json();
    expect(j.result.isError).toBe(true);
    expect(JSON.parse(j.result.content[0].text)).toMatchObject({ reachable: false, httpStatus: 403 });
  });

  test("prompt and resource work", async () => {
    const p: any = await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 7, method: "prompts/get", params: { name: "test_mcp_server", arguments: { url: "https://x.test/mcp" } } }))).json();
    expect(p.result.messages[0].content.text).toContain("probe_server");
    const r: any = await (await handleMcpRequest(post({ jsonrpc: "2.0", id: 8, method: "resources/read", params: { uri: "protomcp://about" } }))).json();
    expect(JSON.parse(r.result.contents[0].text).name).toBe("ProtoMCP");
  });
});

describe("api handlers", () => {
  test("/mcp answers CORS preflight and sets CORS on responses", async () => {
    const pre = await api.fetch(new Request("http://localhost/mcp", { method: "OPTIONS" }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe("*");
    const res = await api.fetch(post(INIT));
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  test("/api/proxy reaches the built-in server in-process", async () => {
    resetRateLimits();
    const res = await proxyApi.fetch(new Request("http://localhost/api/proxy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "builtin://protomcp", body: INIT, headers: {}, transport: "streamable-http" }) }));
    const j: any = await res.json();
    expect(j.ok).toBe(true);
    expect((j.data ?? j.events[0]).result.serverInfo.name).toBe("protomcp");
  });

  test("/api/proxy rejects GET, cross-origin, oversized and invalid JSON; blocks SSRF", async () => {
    resetRateLimits();
    const mk = (init: RequestInit) => proxyApi.fetch(new Request("http://localhost/api/proxy", init));
    expect((await mk({ method: "GET" })).status).toBe(405);
    expect((await mk({ method: "POST", headers: { origin: "https://evil.example", host: "localhost" }, body: "{}" })).status).toBe(403);
    expect((await mk({ method: "POST", body: "{nope" })).status).toBe(400);
    expect((await mk({ method: "POST", headers: { "content-length": String(10 * 1024 * 1024) }, body: "{}" })).status).toBe(413);
    const j: any = await (await mk({ method: "POST", body: JSON.stringify({ url: "http://127.0.0.1:22", body: INIT }) })).json();
    expect(j).toMatchObject({ ok: false, status: 403 });
  });

  test("/api/proxy rate limits", async () => {
    resetRateLimits();
    let last = 200;
    for (let i = 0; i < 125; i++) last = (await proxyApi.fetch(new Request("http://localhost/api/proxy", { method: "POST", headers: { "x-forwarded-for": "9.9.9.9" }, body: "{}" }))).status;
    expect(last).toBe(429);
  });

  test("/api/llm validates before calling any provider", async () => {
    resetRateLimits();
    const res = await llmApi.fetch(new Request("http://localhost/api/llm", { method: "POST", body: JSON.stringify({ provider: "openai" }) }));
    expect(res.status).toBe(400);
  });

  test("/api/health", async () => {
    expect(((await health.fetch()) as Response).status).toBe(200);
  });
});
