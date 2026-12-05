/**
 * MCP proxy core: forwards one JSON-RPC message to a remote MCP server and returns the
 * response in the shape the ProtoMCP UI expects.
 *
 * Fully stateless, so it runs on serverless:
 *  - Streamable HTTP: one POST per call (the MCP session id travels in a header the
 *    browser keeps and replays).
 *  - Legacy SSE: the old deployment pooled a long-lived SSE connection per server. Here,
 *    every call opens its own SSE session, replays `initialize` +
 *    `notifications/initialized` (unless the call *is* initialize), sends the real
 *    message, waits for the reply on the stream, and closes. Slower, but correct.
 */
import { assertPublicUrl, BlockedUrlError } from "./ssrf.js";
import { sseEvents } from "./sse.js";

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface ProxyRequest {
  url: string;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
  transport?: string;
}

export type ProxyResult =
  | { ok: true; streaming: boolean; data?: unknown; events?: unknown[]; notifications?: unknown[]; sessionId: string }
  | { ok: false; status: number; error: string; body: string };

export interface ProxyDeps {
  /** Validates (and may reject) every outbound URL. Defaults to the public-internet guard. */
  validateUrl?: (url: string) => Promise<unknown>;
  fetchFn?: FetchFn;
  /** Handles `builtin://protomcp` in-process. */
  builtinFetch?: FetchFn;
  requestTimeoutMs?: number;
  sseEndpointTimeoutMs?: number;
}

const USER_AGENT = "ProtoMCP-Proxy/1.0 (+https://protomcp.sahanuday.work)";
// Streams must not be compressed: some CDNs buffer a gzip'd SSE stream until a flush, so the
// first event (e.g. the SSE `endpoint`) would never arrive (seen with livescoremcp.com).
const NO_COMPRESSION = { "Accept-Encoding": "identity" } as const;
const DROPPED_HEADERS = new Set([
  "host", "content-length", "connection", "transfer-encoding", "te", "upgrade", "keep-alive",
  "cookie", "set-cookie", "proxy-authorization", "proxy-connection", "expect", "origin", "referer",
]);

export function sanitizeHeaders(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const key = k.trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)) continue;
    if (DROPPED_HEADERS.has(key.toLowerCase()) || key.toLowerCase().startsWith("x-forwarded-") || key.toLowerCase().startsWith("x-vercel-")) continue;
    if (typeof v !== "string" || /[\r\n]/.test(v)) continue;
    out[key] = v;
  }
  return out;
}

function fail(status: number, error: string, body = ""): ProxyResult {
  return { ok: false, status, error, body };
}

const truncate = (s: string, n = 8000) => (s.length > n ? s.slice(0, n) + "…" : s);

function withTimeout(ms: number, outer?: AbortSignal): AbortSignal {
  const t = AbortSignal.timeout(ms);
  return outer ? AbortSignal.any([t, outer]) : t;
}

export function createProxy(deps: ProxyDeps = {}) {
  const validate = deps.validateUrl ?? ((u: string) => assertPublicUrl(u));
  const baseFetch: FetchFn = deps.fetchFn ?? ((u, i) => fetch(u, i));
  const requestTimeout = deps.requestTimeoutMs ?? 28_000;
  const endpointTimeout = deps.sseEndpointTimeoutMs ?? 12_000;

  /** fetch with SSRF validation on every hop; follows 307/308 only (method-preserving). */
  async function safeFetch(rawUrl: string, init: RequestInit, builtin: boolean): Promise<Response> {
    if (builtin && deps.builtinFetch) return deps.builtinFetch(rawUrl, init);
    let url = rawUrl;
    for (let hop = 0; hop < 4; hop++) {
      await validate(url);
      const res = await baseFetch(url, { ...init, redirect: "manual" });
      if ((res.status === 307 || res.status === 308) && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url).toString();
        res.body?.cancel().catch(() => {});
        continue;
      }
      return res;
    }
    throw new Error("Too many redirects.");
  }

  async function httpError(res: Response): Promise<ProxyResult> {
    const text = truncate(await res.text().catch(() => ""));
    if ([301, 302, 303].includes(res.status)) {
      const loc = res.headers.get("location");
      return fail(res.status, `Server redirected the request.${loc ? ` Try: ${loc}` : " Try adding a trailing slash to the URL."}`);
    }
    return fail(res.status, `HTTP Error ${res.status}: ${res.statusText || "request failed"}`, text);
  }

  const idOf = (msg: unknown): string | undefined => {
    const id = (msg as { id?: unknown } | null)?.id;
    return id === undefined || id === null ? undefined : String(id);
  };
  const isResponse = (msg: unknown): boolean => {
    const m = msg as Record<string, unknown> | null;
    return !!m && typeof m === "object" && ("result" in m || "error" in m);
  };

  async function streamable(url: string, body: Record<string, unknown>, headers: Record<string, string>, builtin: boolean): Promise<ProxyResult> {
    const wantId = idOf(body);
    const res = await safeFetch(
      url,
      {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...NO_COMPRESSION, ...headers },
        body: JSON.stringify(body),
        signal: withTimeout(requestTimeout),
      },
      builtin,
    );
    if (!res.ok) return httpError(res);
    const sessionId = res.headers.get("mcp-session-id") ?? "";
    const ct = res.headers.get("content-type") ?? "";

    if (ct.includes("text/event-stream") && res.body) {
      const others: unknown[] = [];
      let match: unknown;
      for await (const ev of sseEvents(res.body)) {
        if (!ev.data || ev.data === "[DONE]") continue;
        let msg: unknown;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          msg = { raw: ev.data };
        }
        if (isResponse(msg) && (wantId === undefined || idOf(msg) === wantId)) {
          match = msg;
          break;
        }
        others.push(msg);
      }
      if (match !== undefined) return { ok: true, streaming: true, events: [match], notifications: others, sessionId };
      if (others.length) return { ok: true, streaming: true, events: others, sessionId };
      return wantId === undefined ? { ok: true, streaming: false, data: {}, sessionId } : fail(0, "SSE stream returned no events.");
    }

    const raw = await res.text();
    if (!raw.trim()) {
      // 202 Accepted with no body is the normal reply to a notification.
      return wantId === undefined || res.status === 202 ? { ok: true, streaming: false, data: {}, sessionId } : fail(0, "Server returned empty body.");
    }
    try {
      return { ok: true, streaming: false, data: JSON.parse(raw), sessionId };
    } catch {
      return { ok: true, streaming: false, data: { raw: truncate(raw, 100_000) }, sessionId };
    }
  }

  async function legacySse(url: string, body: Record<string, unknown>, headers: Record<string, string>): Promise<ProxyResult> {
    const ac = new AbortController();
    const pending = new Map<string, { resolve: (m: unknown) => void; reject: (e: Error) => void }>();
    let endpointResolve!: (u: string) => void;
    let endpointReject!: (e: Error) => void;
    const endpointP = new Promise<string>((res, rej) => {
      endpointResolve = res;
      endpointReject = rej;
    });
    endpointP.catch(() => {});

    const failAll = (e: Error) => {
      endpointReject(e);
      for (const p of pending.values()) p.reject(e);
      pending.clear();
    };

    // One deadline covers connecting, response headers and the first `endpoint` event.
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      endpointReject(new Error("SSE timeout: server did not send an endpoint event in time."));
      ac.abort();
    }, endpointTimeout);

    try {
      const res = await safeFetch(
        url,
        { method: "GET", headers: { "User-Agent": USER_AGENT, Accept: "text/event-stream", "Cache-Control": "no-cache", ...NO_COMPRESSION, ...headers }, signal: withTimeout(300_000, ac.signal) },
        false,
      );
      if (!res.ok) {
        const r = await httpError(res);
        if (!r.ok && r.status === 410) r.error = "SSE endpoint returned 410 Gone — try the Streamable HTTP transport instead.";
        if (!r.ok && r.status === 404) r.error = "SSE endpoint not found (404). Check the URL or try a different transport.";
        return r;
      }
      if (!res.body) return fail(0, "SSE connection returned no body.");

      void (async () => {
        try {
          for await (const ev of sseEvents(res.body!)) {
            if (ev.event === "endpoint") {
              endpointResolve(new URL(ev.data.trim(), url).toString());
            } else if (ev.data && ev.data !== "[DONE]") {
              try {
                const msg = JSON.parse(ev.data);
                const id = idOf(msg);
                if (id !== undefined && isResponse(msg)) {
                  const p = pending.get(id);
                  if (p) {
                    pending.delete(id);
                    p.resolve(msg);
                  }
                }
              } catch {
                /* ignore non-JSON events */
              }
            }
          }
          failAll(new Error("SSE stream closed by server."));
        } catch (e) {
          failAll(e instanceof Error ? e : new Error(String(e)));
        }
      })();

      let postUrl: string;
      try {
        postUrl = await endpointP;
      } finally {
        clearTimeout(timer);
      }
      await validate(postUrl);

      const send = async (msg: Record<string, unknown>, expectReply: boolean): Promise<unknown> => {
        const id = idOf(msg);
        let reply: Promise<unknown> | undefined;
        if (expectReply && id !== undefined) {
          reply = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
          reply.catch(() => {});
        }
        const r = await baseFetch(postUrl, {
          method: "POST",
          headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json", ...NO_COMPRESSION, ...headers },
          body: JSON.stringify(msg),
          redirect: "manual",
          signal: withTimeout(requestTimeout, ac.signal),
        });
        if (!r.ok) {
          const text = truncate(await r.text().catch(() => ""));
          pending.delete(id ?? "");
          throw Object.assign(new Error(`POST to SSE endpoint failed: HTTP Error ${r.status}: ${r.statusText}`), { status: r.status, body: text });
        }
        r.body?.cancel().catch(() => {});
        if (!reply) return undefined;
        return Promise.race([
          reply,
          new Promise((_, rej) => setTimeout(() => rej(new Error("SSE response timeout: no event received within 25s.")), 25_000)),
        ]);
      };

      const method = String(body.method ?? "");
      if (method !== "initialize") {
        await send(
          { jsonrpc: "2.0", id: "protomcp-init", method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "protomcp-proxy", version: "1.0.0" } } },
          true,
        );
        await send({ jsonrpc: "2.0", method: "notifications/initialized" }, false);
      }
      const reply = await send(body, idOf(body) !== undefined);
      return reply === undefined ? { ok: true, streaming: false, data: {}, sessionId: "" } : { ok: true, streaming: true, events: [reply], sessionId: "" };
    } catch (e) {
      if (e instanceof BlockedUrlError) throw e;
      if (timedOut) return fail(0, "SSE timeout: server did not send an endpoint event in time.");
      const err = e as Error & { status?: number; body?: string };
      return fail(err.status ?? 0, err.message, err.body ?? "");
    } finally {
      clearTimeout(timer);
      ac.abort();
    }
  }

  return async function proxy(req: ProxyRequest): Promise<ProxyResult> {
    if (!req || typeof req.url !== "string" || !req.body || typeof req.body !== "object") {
      return fail(400, "Request must include a url and a JSON-RPC body.");
    }
    const headers = sanitizeHeaders(req.headers);
    const builtin = req.url === "builtin://protomcp";
    const url = builtin ? "http://protomcp.internal/mcp" : req.url;
    try {
      if (!builtin) await validate(url);
      if (!builtin && req.transport === "sse") return await legacySse(url, req.body, headers);
      return await streamable(url, req.body, headers, builtin);
    } catch (e) {
      if (e instanceof BlockedUrlError) return fail(403, e.message);
      const err = e as Error;
      if (err.name === "TimeoutError" || err.name === "AbortError") return fail(0, "Request to the MCP server timed out.");
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      return fail(0, cause?.message ? `${err.message}: ${cause.message}` : err.message);
    }
  };
}
