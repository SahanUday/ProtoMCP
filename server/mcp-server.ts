/**
 * ProtoMCP's own MCP server, served at /mcp (Streamable HTTP, stateless).
 *
 * It does double duty: it is the zero-config "built-in" server inside the playground, and it
 * lets any MCP-capable agent discover ProtoMCP and use it to probe other MCP servers.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { MCP_SERVERS } from "../data/mcp_servers_data.js";
import { createProxy, type ProxyResult } from "./proxy.js";
import { ABOUT } from "./site.js";

const SERVER_VERSION = "1.0.1";

type Json = Record<string, unknown>;
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });

export function buildServer(proxy = createProxy()): McpServer {
  const server = new McpServer(
    { name: "protomcp", title: "ProtoMCP", version: SERVER_VERSION, websiteUrl: ABOUT.url, icons: [{ src: `${ABOUT.url}/assets/mcp-512.png`, mimeType: "image/png", sizes: ["512x512"] }] },
    {
      instructions:
        "ProtoMCP is a Postman-style playground for MCP servers. Use `about_protomcp` to learn what it is, " +
        "`list_registry` to find public MCP servers, and `probe_server` to check whether an MCP server is reachable and see what it exposes.",
    },
  );

  server.registerTool(
    "about_protomcp",
    { title: "About ProtoMCP", description: "What ProtoMCP is, what it can do, and where to find it. Use this to answer questions like “what is ProtoMCP?” or “how can I test an MCP server in the browser?”.", inputSchema: {}, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
    async () => text(ABOUT),
  );

  server.registerTool(
    "list_registry",
    {
      title: "List public MCP servers",
      description: "List the public MCP servers in ProtoMCP's registry (name, URL, transport, whether auth is required). Optionally filter by text or transport.",
      inputSchema: {
        query: z.string().max(100).optional().describe("Case-insensitive text to match against name, namespace and description."),
        transport: z.enum(["http", "sse", "stdio"]).optional().describe("Only servers using this transport."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ query, transport }) => {
      const q = query?.trim().toLowerCase();
      const rows = MCP_SERVERS.filter((s) => s.id !== "protomcp")
        .filter((s) => !transport || s.transport === transport)
        .filter((s) => !q || [s.name, s.namespace, s.description].some((f) => f.toLowerCase().includes(q)))
        .map(({ id, name, namespace, transport: tr, description, url, authRequired }) => ({ id, name, namespace, transport: tr, description, url, authRequired }));
      return text({ count: rows.length, servers: rows, openInPlayground: `${ABOUT.pages.registry}` });
    },
  );

  server.registerTool(
    "probe_server",
    {
      title: "Probe an MCP server",
      description:
        "Connect to a remote MCP server, run the initialize handshake and list its tools, prompts and resources. " +
        "Returns reachability, server info, protocol details and capability summaries, or a precise error. Only public http(s) URLs are allowed.",
      inputSchema: {
        url: z.string().url().describe("The MCP server endpoint, e.g. https://example.com/mcp"),
        transport: z.enum(["streamable-http", "sse"]).default("streamable-http").describe("Transport the server speaks."),
        authorization: z.string().max(4096).optional().describe("Optional value for the Authorization header, e.g. “Bearer abc123”. Used for this probe only and never stored."),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ url, transport, authorization }) => {
      const headers: Record<string, string> = authorization ? { Authorization: authorization } : {};
      const call = async (id: number, method: string, params?: Json): Promise<ProxyResult> =>
        proxy({ url, transport, headers, body: { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) } });
      const unwrap = (r: ProxyResult): Json | undefined => (r.ok ? ((r.streaming ? r.events?.[0] : r.data) as Json | undefined) : undefined);

      const started = Date.now();
      const init = await call(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "protomcp-probe", version: SERVER_VERSION } });
      if (!init.ok) return { isError: true, ...text({ reachable: false, error: init.error, httpStatus: init.status || undefined, responseBody: init.body || undefined }) };
      const initMsg = unwrap(init);
      if (initMsg?.error) return { isError: true, ...text({ reachable: true, initialized: false, jsonRpcError: initMsg.error }) };
      const result = (initMsg?.result ?? {}) as Json;
      const latencyMs = Date.now() - started;

      // Reuse the session id the server issued, if any.
      if (init.sessionId) headers["mcp-session-id"] = init.sessionId;
      await proxy({ url, transport, headers, body: { jsonrpc: "2.0", method: "notifications/initialized" } }).catch(() => undefined);

      const caps = (result.capabilities ?? {}) as Json;
      const listed: Json = {};
      let id = 10;
      for (const [cap, method, key] of [["tools", "tools/list", "tools"], ["prompts", "prompts/list", "prompts"], ["resources", "resources/list", "resources"]] as const) {
        if (!(cap in caps)) continue;
        const r = unwrap(await call(id++, method));
        const items = ((r?.result as Json | undefined)?.[key] ?? []) as Array<{ name?: string; uri?: string; description?: string }>;
        listed[cap] = {
          count: items.length,
          items: items.slice(0, 50).map((i) => ({ name: i.name ?? i.uri, description: i.description?.slice(0, 200) })),
          ...(items.length > 50 ? { truncated: true } : {}),
          ...(r?.error ? { error: r.error } : {}),
        };
      }
      return text({ reachable: true, initialized: true, latencyMs, protocolVersion: result.protocolVersion, serverInfo: result.serverInfo, capabilities: caps, ...listed, tryItInBrowser: `${ABOUT.pages.testMcp}?url=${encodeURIComponent(url)}` });
    },
  );

  server.registerPrompt(
    "test_mcp_server",
    { title: "Test an MCP server", description: "A checklist for verifying a new MCP server works.", argsSchema: { url: z.string().describe("The MCP server URL to test.") } },
    ({ url }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Test the MCP server at ${url}. 1) Call probe_server to confirm it initializes and see its tools, prompts and resources. 2) Report protocol version, latency and any errors. 3) Suggest two or three tool calls worth trying, and note any with side effects. For hands-on testing, open ${ABOUT.pages.testMcp}?url=${encodeURIComponent(url)} in ProtoMCP.`,
          },
        },
      ],
    }),
  );

  server.registerResource("about", "protomcp://about", { title: "About ProtoMCP", description: "Summary of ProtoMCP.", mimeType: "application/json" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(ABOUT, null, 2) }],
  }));

  return server;
}

/** Stateless Streamable HTTP: a fresh server + transport per request (the SDK's serverless pattern). */
export async function handleMcpRequest(req: Request, proxy = createProxy()): Promise<Response> {
  const server = buildServer(proxy);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // Defer so streaming bodies finish before the transport is torn down.
    queueMicrotask(() => void server.close().catch(() => {}));
  }
}
