/** POST /api/proxy – CORS-free, SSRF-guarded forwarder for MCP JSON-RPC calls. */
import { guard, json, readJsonBody } from "../server/http.js";
import { handleMcpRequest } from "../server/mcp-server.js";
import { createProxy, type ProxyDeps, type ProxyRequest } from "../server/proxy.js";

export function createProxyApi(deps: ProxyDeps = {}) {
  // `builtin://protomcp` is answered in-process by our own /mcp handler.
  const proxy = createProxy({ builtinFetch: (url, init) => handleMcpRequest(new Request(url, init)), ...deps });
  return {
    async fetch(req: Request): Promise<Response> {
      const blocked = guard(req, "proxy", 120);
      if (blocked) return blocked;
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      if (!body.ok) return body.res;
      return json(await proxy(body.value as ProxyRequest));
    },
  };
}

export default createProxyApi();
