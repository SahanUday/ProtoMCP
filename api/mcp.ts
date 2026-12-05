/** /mcp – ProtoMCP's own MCP server (Streamable HTTP, stateless). Rewritten from /mcp in vercel.json. */
import { json } from "../server/http.js";
import { handleMcpRequest } from "../server/mcp-server.js";
import { clientIp, rateLimit } from "../server/ratelimit.js";

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
          "access-control-allow-headers": "content-type, accept, mcp-session-id, mcp-protocol-version, last-event-id",
          "access-control-max-age": "86400",
        },
      });
    }
    const rl = rateLimit(`mcp:${clientIp(req)}`, 60, 60_000);
    if (!rl.ok) return json({ error: "Rate limit exceeded." }, 429, { "retry-after": String(rl.retryAfterSec) });
    const res = await handleMcpRequest(req);
    const headers = new Headers(res.headers);
    headers.set("access-control-allow-origin", "*"); // public, unauthenticated, read-only server: safe for any MCP client
    headers.set("access-control-expose-headers", "mcp-session-id");
    return new Response(res.body, { status: res.status, headers });
  },
};
