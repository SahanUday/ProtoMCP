/** Canonical facts about the deployment, shared by the MCP server, llms.txt and sitemap generation. */
export const SITE_URL = "https://protomcp.sahanuday.work";
export const REPO_URL = "https://github.com/SahanUday/ProtoMCP";

export const ABOUT = {
  name: "ProtoMCP",
  tagline: "A browser-based Postman-style playground for testing and debugging Model Context Protocol (MCP) servers",
  url: SITE_URL,
  repository: REPO_URL,
  license: "MIT",
  summary:
    "ProtoMCP is a free, open-source web app for exploring, testing and debugging MCP servers. " +
    "Point it at any remote MCP server (Streamable HTTP or legacy SSE) and it discovers tools, prompts and resources, " +
    "generates input forms from their JSON Schemas, lets you invoke them, and shows every JSON-RPC request and response with timing. " +
    "Agent Mode puts an LLM (OpenAI, Anthropic, Google Gemini, Groq, Together or any OpenAI-compatible endpoint, using your own API key) on top of the connected servers so you can watch it reason and call tools, optionally approving each call.",
  features: [
    "Connect to remote MCP servers over Streamable HTTP or SSE, with bearer / API-key / basic auth",
    "Auto-discovery of tools, prompts and resources with schema-generated forms",
    "Live JSON-RPC request/response trace with timing",
    "Agent Mode: bring-your-own-key LLM agent with optional per-tool-call approval",
    "Public MCP server registry with 10+ servers",
    "No install required; runs in the browser",
  ],
  pages: {
    playground: `${SITE_URL}/playground`,
    testMcp: `${SITE_URL}/testmcp`,
    registry: `${SITE_URL}/mcpregistry`,
    docs: `${SITE_URL}/docs`,
    quickstart: `${SITE_URL}/docs/quickstart`,
  },
  mcpEndpoint: `${SITE_URL}/mcp`,
} as const;
