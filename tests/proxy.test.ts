import { afterAll, describe, expect, test } from "bun:test";
import { createProxy, sanitizeHeaders } from "../server/proxy.js";
import { allowAll, serve, sse } from "./helpers.js";

const stoppers: Array<() => void> = [];
afterAll(() => stoppers.forEach((s) => s()));
const proxy = createProxy({ validateUrl: allowAll });
const rpc = (id: number | undefined, method: string, params?: unknown) => ({ jsonrpc: "2.0", ...(id !== undefined ? { id } : {}), method, ...(params ? { params } : {}) });

describe("streamable http", () => {
  const seen: Array<{ headers: Headers; body: any }> = [];
  const srv = serve(async (req) => {
    const body = await req.json();
    seen.push({ headers: req.headers, body });
    const url = new URL(req.url);
    if (url.pathname === "/redirect308") return new Response(null, { status: 308, headers: { location: "/mcp" } });
    if (url.pathname === "/redirect301") return new Response(null, { status: 301, headers: { location: "/mcp/" } });
    if (url.pathname === "/401") return new Response('{"error":"nope"}', { status: 401, statusText: "Unauthorized" });
    if (body.method === "initialize") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", serverInfo: { name: "mock" }, capabilities: { tools: {} } } }), {
        headers: { "content-type": "application/json", "mcp-session-id": "sess-1" },
      });
    }
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (body.method === "tools/list") {
      return new Response(sse({ data: { jsonrpc: "2.0", method: "notifications/progress", params: {} } }, { data: { jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "echo" }] } } }), {
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (body.method === "empty") return new Response("", { status: 200, headers: { "content-type": "application/json" } });
    if (body.method === "text") return new Response("plain words", { headers: { "content-type": "text/plain" } });
    return new Response("{}", { headers: { "content-type": "application/json" } });
  });
  stoppers.push(srv.stop);

  test("plain JSON response + session id", async () => {
    const r = await proxy({ url: `${srv.url}/mcp`, body: rpc(1, "initialize"), headers: { Authorization: "Bearer x" } });
    expect(r).toMatchObject({ ok: true, streaming: false, sessionId: "sess-1" });
    expect((r as any).data.result.serverInfo.name).toBe("mock");
    expect(seen.at(-1)!.headers.get("authorization")).toBe("Bearer x");
    expect(seen.at(-1)!.headers.get("accept")).toContain("text/event-stream");
  });

  test("SSE reply: returns the matching response first and keeps notifications aside", async () => {
    const r: any = await proxy({ url: `${srv.url}/mcp`, body: rpc(7, "tools/list") });
    expect(r.ok).toBe(true);
    expect(r.streaming).toBe(true);
    expect(r.events[0].result.tools[0].name).toBe("echo");
    expect(r.notifications).toHaveLength(1);
  });

  test("notification (no id) with 202 and empty body is ok", async () => {
    const r: any = await proxy({ url: `${srv.url}/mcp`, body: rpc(undefined, "notifications/initialized") });
    expect(r).toMatchObject({ ok: true, data: {} });
  });

  test("empty body for a request is an error", async () => {
    const r: any = await proxy({ url: `${srv.url}/mcp`, body: rpc(2, "empty") });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("empty body");
  });

  test("non-JSON body is wrapped", async () => {
    const r: any = await proxy({ url: `${srv.url}/mcp`, body: rpc(3, "text") });
    expect(r.data).toEqual({ raw: "plain words" });
  });

  test("HTTP errors carry status and body", async () => {
    const r: any = await proxy({ url: `${srv.url}/401`, body: rpc(1, "initialize") });
    expect(r).toMatchObject({ ok: false, status: 401 });
    expect(r.error).toContain("401");
    expect(r.body).toContain("nope");
  });

  test("follows 307/308 but surfaces 301 as a hint", async () => {
    const ok: any = await proxy({ url: `${srv.url}/redirect308`, body: rpc(1, "initialize") });
    expect(ok.ok).toBe(true);
    const hint: any = await proxy({ url: `${srv.url}/redirect301`, body: rpc(1, "initialize") });
    expect(hint.ok).toBe(false);
    expect(hint.error).toContain("redirected");
  });

  test("unreachable server yields an error, not a throw", async () => {
    const r: any = await proxy({ url: "http://127.0.0.1:1/mcp", body: rpc(1, "initialize") });
    expect(r.ok).toBe(false);
  });

  test("timeouts are reported", async () => {
    const slow = serve(async () => new Promise<Response>(() => {}));
    stoppers.push(slow.stop);
    const p = createProxy({ validateUrl: allowAll, requestTimeoutMs: 150 });
    const r: any = await p({ url: slow.url, body: rpc(1, "initialize") });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("timed out");
  });

  test("validates input shape", async () => {
    expect(((await proxy({ url: 5 } as any)) as any).status).toBe(400);
  });
});

describe("SSRF integration", () => {
  const guarded = createProxy();
  test.each(["http://127.0.0.1:8000/mcp", "http://169.254.169.254/latest/meta-data/", "http://localhost/mcp", "file:///etc/passwd", "builtin://jac-mcp"])("blocks %s", async (url) => {
    const r: any = await guarded({ url, body: rpc(1, "initialize") });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
  });

  test("blocks a redirect hop into private space", async () => {
    const calls: string[] = [];
    const p = createProxy({
      validateUrl: async (u) => {
        calls.push(u);
        if (u.includes("169.254")) throw new (await import("../server/ssrf.js")).BlockedUrlError("blocked");
      },
      fetchFn: async (u) => (u.includes("evil") ? new Response(null, { status: 307, headers: { location: "http://169.254.169.254/x" } }) : new Response("{}")),
    });
    const r: any = await p({ url: "https://evil.example/mcp", body: rpc(1, "initialize") });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(calls).toContain("http://169.254.169.254/x");
  });
});

describe("legacy SSE", () => {
  const log: string[] = [];
  const srv = serve((req) => {
    const url = new URL(req.url);
    if (url.pathname === "/sse") {
      log.push("open");
      const sid = Math.random().toString(36).slice(2);
      let ctl!: ReadableStreamDefaultController<Uint8Array>;
      const enc = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          ctl = c;
          sessions.set(sid, (m) => c.enqueue(enc.encode(sse({ event: "message", data: m }))));
          c.enqueue(enc.encode(sse({ event: "endpoint", data: `/messages?sid=${sid}` })));
        },
        cancel() {
          sessions.delete(sid);
          log.push("closed");
        },
      });
      void ctl;
      return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    }
    if (url.pathname === "/messages") {
      return req.json().then((body: any) => {
        log.push(body.method);
        const push = sessions.get(url.searchParams.get("sid")!);
        if (!push) return new Response("gone", { status: 404 });
        if (body.id !== undefined) push({ jsonrpc: "2.0", id: body.id, result: { echo: body.method } });
        return new Response("Accepted", { status: 202 });
      });
    }
    return new Response("nope", { status: 404 });
  });
  const sessions = new Map<string, (m: unknown) => void>();
  stoppers.push(srv.stop);

  test("initialize opens a session and returns the streamed reply", async () => {
    await Bun.sleep(20);
    log.length = 0;
    const r: any = await proxy({ url: `${srv.url}/sse`, body: rpc(1, "initialize"), transport: "sse" });
    expect(r.ok).toBe(true);
    expect(r.events[0].result.echo).toBe("initialize");
    await Bun.sleep(50);
    expect(log).toEqual(["open", "initialize", "closed"]);
  });

  test("other calls replay initialize first, then send the real request", async () => {
    await Bun.sleep(100);
    log.length = 0;
    const r: any = await proxy({ url: `${srv.url}/sse`, body: rpc(5, "tools/list"), transport: "sse" });
    expect(r.events[0].result.echo).toBe("tools/list");
    await Bun.sleep(50);
    expect(log.slice(0, 4)).toEqual(["open", "initialize", "notifications/initialized", "tools/list"]);
  });

  test("404 on the SSE endpoint gives a helpful message", async () => {
    const r: any = await proxy({ url: `${srv.url}/missing`, body: rpc(1, "initialize"), transport: "sse" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("404");
  });

  test("an SSE endpoint pointing at a private address is blocked", async () => {
    const evil = serve(() => new Response(sse({ event: "endpoint", data: "http://169.254.169.254/steal" }), { headers: { "content-type": "text/event-stream" } }));
    stoppers.push(evil.stop);
    const p = createProxy({
      validateUrl: async (u) => {
        if (u.includes("169.254")) throw new (await import("../server/ssrf.js")).BlockedUrlError("blocked");
      },
    });
    const r: any = await p({ url: `${evil.url}/sse`, body: rpc(1, "initialize"), transport: "sse" });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  test("no endpoint event -> timeout error", async () => {
    const silent = serve(() => new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "text/event-stream" } }));
    stoppers.push(silent.stop);
    const p = createProxy({ validateUrl: allowAll, sseEndpointTimeoutMs: 150 });
    const r: any = await p({ url: silent.url, body: rpc(1, "initialize"), transport: "sse" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("endpoint");
  });
});

describe("sanitizeHeaders", () => {
  test("drops hop-by-hop, cookie and spoofable headers; keeps auth and custom", () => {
    const h = sanitizeHeaders({ Authorization: "Bearer a", "X-API-Key": "k", Host: "evil", Cookie: "s=1", "X-Forwarded-For": "1.1.1.1", "x-vercel-id": "x", "Bad Name": "v", "X-Ok": "line\r\nbreak", Num: 5 });
    expect(h).toEqual({ Authorization: "Bearer a", "X-API-Key": "k" });
  });
});
