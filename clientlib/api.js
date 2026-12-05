/**
 * Thin browser client for ProtoMCP's serverless API. Plain JS so it can be imported from
 * Jac client code and unit-tested with bun.
 */

export const PROXY_ENDPOINT = "/api/proxy";
export const LLM_ENDPOINT = "/api/llm";

/** Forward one JSON-RPC message through the proxy. Always resolves to `{ok, ...}`; never throws. */
export async function proxyCall({ url, body, headers, transport }, fetchImpl = fetch, signal) {
  try {
    const res = await fetchImpl(PROXY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, body, headers: headers || {}, transport: transport || "streamable-http" }),
      signal,
    });
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON error page */
    }
    if (!json) return { ok: false, status: res.status, error: `Proxy returned HTTP ${res.status}`, body: "" };
    if (json.ok === undefined) return { ok: false, status: res.status, error: json.error || `Proxy returned HTTP ${res.status}`, body: "" };
    return json;
  } catch (e) {
    if (e && e.name === "AbortError") return { ok: false, status: 0, error: "Cancelled", body: "" };
    return { ok: false, status: 0, error: "Could not reach the ProtoMCP proxy: " + (e && e.message ? e.message : String(e)), body: "" };
  }
}

/** Pull the JSON-RPC message out of a proxy result (handles JSON and SSE-shaped replies). */
export function rpcMessage(result) {
  if (!result || !result.ok) return null;
  if (result.streaming && result.events && result.events.length) return result.events[0];
  return result.data === undefined ? null : result.data;
}

export function authHeaders(auth) {
  const h = {};
  if (!auth || !auth.value) return h;
  if (auth.type === "bearer") h.Authorization = "Bearer " + auth.value;
  else if (auth.type === "apikey") h[auth.headerName || "X-API-Key"] = auth.value;
  else if (auth.type === "basic") h.Authorization = "Basic " + auth.value;
  return h;
}
