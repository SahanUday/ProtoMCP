/**
 * Single source of truth for SEO: per-route titles/descriptions, structured data and FAQ copy.
 *
 * - In the browser, `applySeo(pathname)` keeps <head> correct during client-side navigation.
 * - At build time, scripts/prerender.mjs loads the real app in headless Chrome, so the very same
 *   code produces the head baked into each static HTML file; it also reads ROUTES for the sitemap.
 */

export const SITE_URL = "https://protomcp.sahanuday.work";
export const SITE_NAME = "ProtoMCP";
export const REPO_URL = "https://github.com/SahanUday/ProtoMCP";
export const OG_IMAGE = { url: SITE_URL + "/assets/banner-dark.png", width: 1165, height: 695, alt: "ProtoMCP – a Postman-style playground for MCP servers" };

/** Routes that are prerendered to static HTML and listed in the sitemap. */
export const ROUTES = {
  "/": {
    title: "ProtoMCP – Online MCP Playground & Inspector for MCP Servers",
    description: "Free browser-based MCP client. Connect to any remote MCP server, run tools, prompts and resources, trace every JSON-RPC call and test with an AI agent. No install.",
    priority: "1.0",
  },
  "/testmcp": {
    title: "Test an MCP Server Online – Connect & Inspect | ProtoMCP",
    description: "Paste an MCP server URL, pick Streamable HTTP or SSE, add auth and connect in seconds. Inspect tools, prompts and resources right in your browser.",
    priority: "0.9",
  },
  "/mcpregistry": {
    title: "MCP Server Registry – Public MCP Servers to Try | ProtoMCP",
    description: "Browse public remote MCP servers (GitHub, Cloudflare Docs, Hugging Face, Exa and more) and open any of them in the ProtoMCP playground with one click.",
    priority: "0.8",
  },
  "/docs": {
    title: "ProtoMCP Documentation – Guides for Testing MCP Servers",
    description: "Documentation for ProtoMCP: connect remote and local MCP servers, explore tools, prompts and resources, and debug with Agent Mode.",
    priority: "0.8",
  },
  "/docs/quickstart": {
    title: "Quickstart – Test Your First MCP Server | ProtoMCP Docs",
    description: "Connect your first MCP server in under a minute: choose a transport, enter the URL and auth, then run a tool and read the live JSON-RPC trace.",
    priority: "0.8",
  },
  "/docs/connect_mcp/remote": {
    title: "Connect a Remote MCP Server (Streamable HTTP & SSE) | ProtoMCP Docs",
    description: "How to connect remote MCP servers over Streamable HTTP or SSE, configure bearer, API-key and basic auth, and fix common connection errors.",
    priority: "0.7",
  },
  "/docs/connect_mcp/local": {
    title: "Test a Local MCP Server with a Tunnel (ngrok) | ProtoMCP Docs",
    description: "Hosted tools can't reach localhost. Expose a local MCP server with an ngrok or Cloudflare tunnel and test it in ProtoMCP, step by step.",
    priority: "0.7",
  },
  "/docs/explore_mode": {
    title: "Explore Mode – Run MCP Tools, Prompts & Resources | ProtoMCP Docs",
    description: "Use Explore Mode to execute MCP tools from auto-generated forms, preview prompts, read resources and inspect request history with timings.",
    priority: "0.7",
  },
  "/docs/agent_mode": {
    title: "Agent Mode – Test MCP Servers with an AI Agent | ProtoMCP Docs",
    description: "Put an LLM (OpenAI, Anthropic, Gemini, Groq, Together or custom) on top of your MCP servers, watch each reasoning and tool step, and approve calls.",
    priority: "0.7",
  },
  "/docs/desktop_app": {
    title: "ProtoMCP Desktop App – Roadmap | ProtoMCP Docs",
    description: "The planned ProtoMCP desktop app will add localhost and stdio MCP server support. See what is coming.",
    priority: "0.3",
  },
};

/** Pages that exist but should not be indexed. */
const NOINDEX = { "/playground": "MCP Playground Workspace | ProtoMCP", "/docs/blog": "Blog | ProtoMCP" };

export const FAQ = [
  {
    q: "What is ProtoMCP?",
    a: "ProtoMCP is a free, open-source, browser-based playground for Model Context Protocol (MCP) servers. It works like Postman for MCP: connect to a server, browse its tools, prompts and resources, run them from auto-generated forms and watch every JSON-RPC request and response with timing.",
  },
  {
    q: "How do I test an MCP server online?",
    a: "Open the ProtoMCP playground, paste the server URL, choose Streamable HTTP or SSE, add authentication if the server needs it and click Connect. ProtoMCP lists the server's tools, prompts and resources so you can run them straight away.",
  },
  {
    q: "Which MCP transports does ProtoMCP support?",
    a: "Streamable HTTP (the current standard) and legacy SSE. stdio servers can't run in a browser; expose them over HTTP with a tunnel or run them behind an HTTP wrapper.",
  },
  {
    q: "Can I test an MCP server running on localhost?",
    a: "Not directly: the hosted proxy runs on the internet and cannot reach your machine. Expose the server with a tunnel such as ngrok or Cloudflare Tunnel, or run ProtoMCP locally from the open-source repository.",
  },
  {
    q: "What is Agent Mode and are my API keys safe?",
    a: "Agent Mode lets an LLM from OpenAI, Anthropic, Google Gemini, Groq, Together or any OpenAI-compatible endpoint use your connected MCP servers while you watch each step. You bring your own API key. It stays in your browser session and is forwarded to the model provider only for each request through a stateless relay; ProtoMCP does not store or log it.",
  },
  {
    q: "How is ProtoMCP different from MCP Inspector?",
    a: "ProtoMCP runs entirely in the browser with nothing to install, connects to several servers at once, generates forms from JSON Schema, keeps a live request trace and adds an AI agent mode. MCP Inspector is a developer tool you run locally and it also supports stdio servers.",
  },
];

const norm = (p) => {
  const path = (p || "/").split("?")[0].split("#")[0];
  return path.length > 1 ? path.replace(/\/+$/, "") : "/";
};

export function metaFor(pathname) {
  const path = norm(pathname);
  const route = ROUTES[path];
  if (route) return { path, indexable: true, ...route };
  if (NOINDEX[path] || path.startsWith("/playground")) {
    return { path, indexable: false, title: NOINDEX[path] || "MCP Playground Workspace | ProtoMCP", description: ROUTES["/"].description };
  }
  return { path, indexable: false, notFound: true, title: "Page not found | ProtoMCP", description: "This page does not exist." };
}

const person = { "@type": "Person", name: "Sahan Udayanga", url: "https://sahanuday.work", sameAs: ["https://github.com/SahanUday"] };

export function structuredData(meta) {
  const url = SITE_URL + (meta.path === "/" ? "/" : meta.path);
  const docs = [];
  if (meta.path === "/") {
    docs.push(
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        url: SITE_URL + "/",
        description: ROUTES["/"].description,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web",
        browserRequirements: "Requires a modern web browser",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        license: "https://opensource.org/licenses/MIT",
        codeRepository: REPO_URL,
        image: OG_IMAGE.url,
        author: person,
        featureList: [
          "Connect to remote MCP servers over Streamable HTTP or SSE",
          "Run tools, prompts and resources from schema-generated forms",
          "Live JSON-RPC request and response trace",
          "Agent Mode with bring-your-own-key LLMs",
          "Public MCP server registry",
        ],
      },
      { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, alternateName: ["ProtoMCP MCP Playground", "protomcp.sahanuday.work"], url: SITE_URL + "/" },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    );
  } else if (meta.indexable) {
    const crumbs = [{ name: "Home", url: SITE_URL + "/" }];
    if (meta.path.startsWith("/docs")) crumbs.push({ name: "Docs", url: SITE_URL + "/docs" });
    if (meta.path !== "/docs") crumbs.push({ name: meta.title.split(" | ")[0].split(" – ")[0], url });
    docs.push({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
    });
    if (meta.path.startsWith("/docs/")) {
      docs.push({ "@context": "https://schema.org", "@type": "TechArticle", headline: meta.title.split(" | ")[0], description: meta.description, url, author: person, isPartOf: { "@type": "WebSite", name: SITE_NAME, alternateName: ["ProtoMCP MCP Playground", "protomcp.sahanuday.work"], url: SITE_URL + "/" } });
    }
  }
  return docs;
}

function setMeta(doc, attr, key, content) {
  let el = doc.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = doc.createElement("meta");
    el.setAttribute(attr, key);
    doc.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/** Update <head> for the given route. Safe to call repeatedly. */
export function applySeo(pathname, doc) {
  doc = doc || document;
  const meta = metaFor(pathname);
  const url = SITE_URL + (meta.path === "/" ? "/" : meta.path);
  doc.title = meta.title;
  setMeta(doc, "name", "description", meta.description);
  setMeta(doc, "name", "robots", meta.indexable ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, nofollow");
  setMeta(doc, "property", "og:title", meta.title);
  setMeta(doc, "property", "og:description", meta.description);
  setMeta(doc, "property", "og:url", url);
  setMeta(doc, "property", "og:type", "website");
  setMeta(doc, "property", "og:site_name", SITE_NAME);
  setMeta(doc, "property", "og:image", OG_IMAGE.url);
  setMeta(doc, "property", "og:image:width", String(OG_IMAGE.width));
  setMeta(doc, "property", "og:image:height", String(OG_IMAGE.height));
  setMeta(doc, "property", "og:image:alt", OG_IMAGE.alt);
  setMeta(doc, "name", "twitter:card", "summary_large_image");
  setMeta(doc, "name", "twitter:title", meta.title);
  setMeta(doc, "name", "twitter:description", meta.description);
  setMeta(doc, "name", "twitter:image", OG_IMAGE.url);

  let link = doc.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = doc.createElement("link");
    link.setAttribute("rel", "canonical");
    doc.head.appendChild(link);
  }
  link.setAttribute("href", url);

  doc.head.querySelectorAll("script[data-protomcp-ld]").forEach((n) => n.remove());
  for (const data of structuredData(meta)) {
    const s = doc.createElement("script");
    s.type = "application/ld+json";
    s.setAttribute("data-protomcp-ld", "1");
    s.text = JSON.stringify(data);
    doc.head.appendChild(s);
  }
  return meta;
}
