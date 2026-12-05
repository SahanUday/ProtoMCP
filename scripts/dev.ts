/**
 * Local server that mirrors the Vercel setup: serves ./site (built by `bun run build`) and the
 * serverless handlers in ./api. Usage: bun scripts/dev.ts [port] [--allow-private]
 */
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import health from "../api/health.js";
import { createLlmApi } from "../api/llm.js";
import mcp from "../api/mcp.js";
import { createProxyApi } from "../api/proxy.js";

// `--allow-private` disables the SSRF guard so the app can be tested against servers on localhost.
// It exists only in this local script; the deployed functions always enforce the guard.
const allowPrivate = process.argv.includes("--allow-private");
const allow = async () => undefined;
const llm = createLlmApi(allowPrivate ? { validateUrl: allow } : {});
const proxy = createProxyApi(allowPrivate ? { validateUrl: allow } : {});
const site = resolve(import.meta.dir, "../site");
const port = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? process.env.PORT ?? 3000);
const routes: Record<string, { fetch(req: Request): Response | Promise<Response> }> = {
  "/api/proxy": proxy, "/api/llm": llm, "/api/mcp": mcp, "/mcp": mcp, "/api/health": health,
};

Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const handler = routes[path];
    if (handler) return handler.fetch(req);
    let file = join(site, path);
    if (!file.startsWith(site)) return new Response("Forbidden", { status: 403 });
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (existsSync(file) && statSync(file).isFile()) return new Response(Bun.file(file));
    if (path.startsWith("/playground")) return new Response(Bun.file(join(site, "app.html")));
    return new Response(Bun.file(join(site, "404.html")), { status: 404 });
  },
});
console.log(`ProtoMCP dev server: http://127.0.0.1:${port}`);
