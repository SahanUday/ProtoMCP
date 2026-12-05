/**
 * Central MCP server registry – add new servers here.
 * Plain JS so both the Jac client UI and the serverless /mcp endpoint share one source of truth.
 * `builtin://protomcp` is resolved by the proxy to this deployment's own /mcp endpoint.
 */
export const MCP_SERVERS = [
  {
    "id": "protomcp",
    "name": "ProtoMCP",
    "namespace": "protomcp.sahanuday.work",
    "transport": "http",
    "description": "ProtoMCP's own MCP server. Zero-config demo: list the public registry, probe any MCP server's reachability and capabilities, and get help with MCP testing.",
    "url": "builtin://protomcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "github-copilot",
    "name": "GitHub Copilot",
    "namespace": "github.com",
    "transport": "http",
    "description": "Official GitHub Copilot MCP server. Access Copilot-powered AI capabilities via Streamable HTTP.",
    "url": "https://api.githubcopilot.com/mcp/",
    "auth": "bearer",
    "authRequired": true
  },
  {
    "id": "webzum",
    "name": "WebZum",
    "namespace": "webzum.com",
    "transport": "http",
    "description": "WebZum MCP server providing web-based tools and integrations via Streamable HTTP.",
    "url": "https://webzum.com/api/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "astro-docs",
    "name": "Astro Docs",
    "namespace": "docs.astro.build",
    "transport": "http",
    "description": "Official Astro documentation MCP server. Query and explore the full Astro framework documentation.",
    "url": "https://mcp.docs.astro.build/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "exa-search",
    "name": "Exa Search",
    "namespace": "exa.ai",
    "transport": "http",
    "description": "Exa AI-powered search MCP server. Perform semantic web searches and retrieve structured results.",
    "url": "https://mcp.exa.ai/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "hugging-face",
    "name": "Hugging Face",
    "namespace": "hf.co",
    "transport": "http",
    "description": "Official Hugging Face MCP server. Access models, datasets, and AI resources from the Hugging Face hub.",
    "url": "https://hf.co/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "remote-mcp",
    "name": "Remote MCP",
    "namespace": "remote-mcp.com",
    "transport": "http",
    "description": "Remote MCP server providing remote tool execution and integration capabilities via Streamable HTTP.",
    "url": "https://mcp.remote-mcp.com",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "manifold",
    "name": "Manifold",
    "namespace": "manifold.markets",
    "transport": "http",
    "description": "Manifold Markets MCP server. Access prediction market data, questions, and trading information.",
    "url": "https://api.manifold.markets/v0/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "javadocs",
    "name": "Javadocs",
    "namespace": "javadocs.dev",
    "transport": "http",
    "description": "Javadocs MCP server. Search and query Java API documentation from across the Java ecosystem.",
    "url": "https://www.javadocs.dev/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "ferryhopper",
    "name": "Ferryhopper",
    "namespace": "ferryhopper.com",
    "transport": "http",
    "description": "Ferryhopper MCP server. Access ferry routes, schedules, and booking data across the Mediterranean.",
    "url": "https://mcp.ferryhopper.com/mcp",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "coingecko",
    "name": "CoinGecko",
    "namespace": "coingecko.com",
    "transport": "sse",
    "description": "CoinGecko cryptocurrency data platform MCP server. Access real-time and historical prices, market caps, trading volumes, and crypto metadata.",
    "url": "https://mcp.api.coingecko.com/sse",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "livescore",
    "name": "LiveScore MCP",
    "namespace": "livescoremcp.com",
    "transport": "sse",
    "description": "LiveScore MCP server. Access live sports scores, fixtures, results, and standings across major leagues and competitions.",
    "url": "https://livescoremcp.com/sse",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "tweetsave",
    "name": "TweetSave",
    "namespace": "tweetsave.org",
    "transport": "sse",
    "description": "TweetSave MCP server. Save, search, and retrieve tweets and social media content via SSE transport.",
    "url": "https://mcp.tweetsave.org/sse",
    "auth": "none",
    "authRequired": false
  },
  {
    "id": "cloudflare-docs",
    "name": "Cloudflare Docs",
    "namespace": "cloudflare.com",
    "transport": "sse",
    "description": "Official Cloudflare documentation MCP server. Query the full Cloudflare developer docs, Workers, Pages, R2, D1, and platform references.",
    "url": "https://docs.mcp.cloudflare.com/sse",
    "auth": "none",
    "authRequired": false
  }
];
