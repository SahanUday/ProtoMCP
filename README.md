
<div align="center">

<img src="assets/mcp.png" alt="ProtoMCP" width="100" />

# ProtoMCP

**Postman for MCP servers — connect, explore, and test from your browser**

[![MCP](https://img.shields.io/badge/MCP-v2024--11--16-blue?style=flat-square)](https://modelcontextprotocol.io)
[![Built with Jac](https://img.shields.io/badge/Built%20with-Jac-orange?style=flat-square)](https://jaseci.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/SahanUday/ProtoMCP?style=flat-square)](https://github.com/SahanUday/ProtoMCP/stargazers)
[![mcptry](https://mcptry.com/badge/io.github.SahanUday/protomcp)](https://mcptry.com/servers/io.github.SahanUday/protomcp)

[Live Demo](https://protomcp.sahanuday.work/) &nbsp;·&nbsp; [Docs](https://protomcp.sahanuday.work/docs) &nbsp;·&nbsp; [Get Started](#get-started)

<a href="https://protomcp.sahanuday.work/">
  <img src="./assets/ProtoMCPDemo.gif" width="800" alt="ProtoMCP Demo">
</a>

</div>

---

ProtoMCP is a browser-based inspector for MCP servers. Point it at any MCP server — local or remote — and you get a full UI to browse tools, prompts, and resources, fire requests, and watch every JSON-RPC exchange in real time.

## Why ProtoMCP?

- **Browser-only** — No native app, no extensions, no localhost stdio gaps
- **Multi-server** — Connect 10+ public MCP servers in a single workspace
- **Real-time trace** — Watch every JSON-RPC exchange live (Claude Desktop doesn't show this)
- **Zero-config introspection** — Auto-discovers tools, prompts, resources from schemas

## How It Compares

| | ProtoMCP | Claude Desktop | MCP Inspector (CLI) |
|---|:---:|:---:|:---:|
| Browser-based | ✅ | ❌ | ❌ |
| Multi-server | ✅ | ✅ | ❌ |
| JSON-RPC trace | ✅ | ❌ | ✅ |
| Auto-generated forms | ✅ | ❌ | ❌ |
| Agent mode | ✅ | ✅ | ❌ |
| Choose LLM provider | ✅ | ❌ | ❌ |
| No install needed | ✅ | ❌ | ❌ |

## What it does

### Explore Mode
Connects to any MCP server over Streamable HTTP or SSE. Once connected, ProtoMCP discovers all capabilities automatically and generates input forms from the server's JSON Schema — so you can invoke tools, preview prompts, and browse resources without writing a single line of code. Every request and response is logged with timing data in a live panel alongside.

### Agent Mode
Drops an AI assistant on top of your connected servers. Pick a provider (OpenAI, Anthropic, Gemini, Groq, or others), write a prompt, and watch the agent reason and call tools across all connected servers in real time. You can require confirmation before each tool call if you want to stay in the loop — useful when the tools have side effects.

Multiple servers can be connected at the same time. Tools and resources from all of them are aggregated into a single workspace, so you can mix and match across servers in a single agent session.

## Get Started

**Hosted** — no setup, open in your browser:

**[https://protomcp.sahanuday.work/](https://protomcp.sahanuday.work/)**

**Run locally** (needs [bun](https://bun.sh) and Python 3.12+; no separate Chrome install — the build downloads its own headless Chromium):

```bash
curl -sSL https://raw.githubusercontent.com/SahanUday/ProtoMCP/master/install.sh | bash
cd ProtoMCP
bun run dev        # http://127.0.0.1:3000
```

Or by hand:

```bash
git clone https://github.com/SahanUday/ProtoMCP.git && cd ProtoMCP
bun install
bun run build      # Jac client bundle -> prerendered static site in ./site
bun run dev        # serves ./site and the API on http://127.0.0.1:3000
```

Run locally to reach MCP servers on `localhost` — the hosted proxy blocks private addresses by design. Start the dev server with `bun scripts/dev.ts --allow-private` to lift that restriction on your own machine. See the [local-server guide](https://protomcp.sahanuday.work/docs/connect_mcp/local) for the tunnel alternative.

> The UI is written in [Jac](https://jaseci.org) and pinned to `jaclang==0.14.0` / `jac-client==0.3.12` (see `scripts/vercel-build.sh`). The build always starts from a clean `.jac/` because incremental state can go stale.

## Use ProtoMCP from an agent

ProtoMCP is itself an MCP server (Streamable HTTP, no auth, read-only) at **`https://protomcp.sahanuday.work/mcp`**:

| Tool | What it does |
|---|---|
| `about_protomcp` | What ProtoMCP is and where to find it |
| `list_registry` | List public MCP servers, filterable by text or transport |
| `probe_server` | Connect to any public MCP server URL, run the handshake and list its tools, prompts and resources |

```bash
claude mcp add --transport http protomcp https://protomcp.sahanuday.work/mcp
```

It is also available inside the playground as the built-in `builtin://protomcp` server. A machine-readable summary lives at [`/llms.txt`](https://protomcp.sahanuday.work/llms.txt).

## Featured Servers

| Name | Transport | Use Case |
|------|-----------|----------|
| GitHub Copilot | HTTP | Code-aware search |
| Exa Search | HTTP | AI web search |
| Hugging Face | HTTP | Model metadata |

**Built-in server** (no URL required):
- `builtin://protomcp` — ProtoMCP's own MCP server, handy for a zero-config demo

[View all 10+ servers →](https://protomcp.sahanuday.work/mcpregistry)

## Transport Support

| Transport | Description | Session Management |
|-----------|-------------|-------------------|
| **Streamable HTTP** | Modern, session-aware | Auto-managed via `mcp-session-id` header |
| **SSE** | Legacy Server-Sent Events | Connection-based, auto-discovered |

## Authentication

| Type | Header Config |
|------|---------------|
| Bearer Token | `Authorization: Bearer <token>` |
| API Key | Custom header name + value |
| Basic Auth | `Authorization: Basic <base64>` |
| None | No headers |

## Architecture

```mermaid
graph TB
    User(["User"])

    subgraph Browser["Browser (Jac client UI, prerendered per route)"]
        UI["Explore / Agent UI"]
        Loop["Agent loop (ReAct)"]
    end

    subgraph Vercel["Vercel (stateless functions)"]
        Proxy["/api/proxy<br/>CORS + SSRF guard"]
        LLM["/api/llm<br/>1 model turn per call"]
        Self["/mcp<br/>ProtoMCP's own MCP server"]
    end

    subgraph External["External services"]
        MCP["MCP servers"]
        Prov["LLM providers"]
    end

    User --> UI
    UI --> Loop
    UI -->|"JSON-RPC"| Proxy
    Loop -->|"tool calls"| Proxy
    Loop -->|"model turns"| LLM
    Proxy <--> MCP
    LLM <--> Prov
    Agents(["MCP clients / AI agents"]) --> Self
```

- **Static site, prerendered.** `scripts/prerender.mjs` renders every public route in headless Chrome and saves the DOM, so search engines and AI crawlers that don't run JavaScript see real content. Titles, descriptions, canonicals and JSON-LD come from one module, `clientlib/seo.js`.
- **Stateless API.** No sessions live on the server. The browser owns the agent loop, so "approve each tool call" is just a promise, and an API key only travels to the model provider for the duration of one request (it is never stored or logged).
- **SSRF guard.** `/api/proxy` forwards user-supplied URLs, so every URL, redirect hop and SSE endpoint is checked against loopback, private, link-local and metadata ranges (`server/ssrf.ts`).
- **Legacy SSE** is emulated statelessly: each call opens an SSE session, replays `initialize`, sends the request and closes.

## Project layout

| Path | Purpose |
|---|---|
| `pages/`, `components/`, `hooks/`, `store/` | Jac client UI |
| `clientlib/` | Plain-JS modules imported by the UI: API client, agent loop, SEO |
| `api/`, `server/` | Vercel functions (`/api/proxy`, `/api/llm`, `/mcp`) and their logic |
| `scripts/` | Build (`vercel-build.sh`), prerender, local dev server |
| `public/` | Static files: robots.txt, llms.txt, icons, MCP server card |
| `tests/` | `bun test` suite |

## Tech Stack

| Layer | Technology |
|---|---|
| UI framework | [Jac (Jaseci)](https://jaseci.org) `jaclang 0.14.0` + `jac-client 0.3.12` |
| Styling | Tailwind CSS v4 |
| Editor | Monaco Editor |
| API | TypeScript on Vercel Functions, [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk) |
| LLM providers | OpenAI-compatible chat completions (OpenAI, Groq, Together, Gemini, custom) and Anthropic Messages |
| Hosting | Vercel (Hobby), prerendered static output |

## Development

```bash
bun install
bun test             # unit + integration tests (SSRF, proxy, SSE, LLM adapters, MCP server, agent loop)
bun run typecheck
bun run build        # needs Python 3.12+; produces ./site
bun run dev          # local server mirroring the Vercel setup
```

## Deployment

Pushing to `master` deploys to Vercel. `vercel.json` sets the build command and output directory; the only configuration is the custom domain. There are no environment variables or secrets.

## Session Storage

- `mcp_saved_connections` — connection configs (URL, auth, transport)
- `mcp_agent_session_history` — agent chat sessions (max 5)
- `mcp_llm_api_key` — only if "Keep for session" is ticked

## Roadmap

- **Desktop App** — Native app via [Tauri](https://tauri.app) with direct localhost and stdio transport support. See the [Desktop App docs](https://protomcp.sahanuday.work/docs/desktop_app).

### Adding a New Server to Registry

Edit [`data/mcp_servers_data.js`](data/mcp_servers_data.js):

```js
{
  id: "your-server",
  name: "Your Server",
  namespace: "example.com",
  transport: "http", // or "sse"
  description: "Single-line description",
  url: "https://example.com/mcp",
  auth: "bearer", // or "apikey", "basic", "none"
  authRequired: true,
}
```

The same list feeds the registry page and the `list_registry` tool of the `/mcp` server.

## Contributing

Issues and pull requests are welcome. If you're fixing a bug, open a PR directly. If you're adding something new, open an issue first so we can align on the approach before you build it.

Check [open issues](https://github.com/SahanUday/ProtoMCP/issues) for things tagged `good first issue` or `help wanted`.

## License

MIT — see [LICENSE](LICENSE) for details.

---

<div align="center">

[Live Demo](https://protomcp.sahanuday.work/) &nbsp;·&nbsp; [Docs](https://protomcp.sahanuday.work/docs) &nbsp;·&nbsp; [MCP Specification](https://modelcontextprotocol.io) &nbsp;·&nbsp; [Jaseci Labs](https://github.com/jaseci-labs)

</div>

---

<p align="center">
  Created by <a href="https://github.com/SahanUday">Sahan Uday</a> · Built with ❤️ with <a href="https://github.com/jaseci-labs">Jaseci Labs</a>
</p>
