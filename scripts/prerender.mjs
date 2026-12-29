/**
 * Assemble the deployable site in ./site:
 *   1. copy the Jac client bundle (.jac/client/dist) and ./public
 *   2. render every indexable route in headless Chrome and save the resulting DOM as static HTML
 *      (so crawlers that don't run JavaScript, e.g. GPTBot/ClaudeBot/PerplexityBot, see real content)
 *   3. write sitemap.xml, a pristine app shell (for app-only routes) and a real 404 page
 *
 * The browser runs the *real* app, so there is no second copy of the content to keep in sync.
 * Fails the build if a page renders without a title, h1, canonical or valid JSON-LD.
 */
import { createServer } from "node:http";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, ".jac/client/dist");
const out = join(root, "site");
const { ROUTES, SITE_URL, metaFor } = await import(pathToFileURL(join(root, "clientlib/seo.js")).href);

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain", ".webmanifest": "application/manifest+json", ".xml": "application/xml" };

// ── 1. assemble ──────────────────────────────────────────────────────────────
if (!existsSync(join(dist, "index.html"))) throw new Error(`Missing ${dist}/index.html – run \`jac build main.jac\` first.`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(dist, out, { recursive: true, filter: (src) => !src.endsWith(".map") && !src.endsWith("index.html") });
cpSync(join(root, "public"), out, { recursive: true });

const template = readFileSync(join(dist, "index.html"), "utf8");
// The Jac build emits relative asset URLs and *unquoted* multi-word meta attributes
// (`<meta name=description content=A Postman-style lab ... />`), which parse into junk attributes.
// Only take the three things we need from it and write a clean, properly quoted head ourselves.
const abs = (u) => (/^(https?:|\/)/.test(u) ? u : "/" + u);
const clientJs = abs(template.match(/<script type="module" src="([^"]+)"/)?.[1] ?? "");
const stylesCss = abs(template.match(/<link rel="stylesheet" href="([^"]+)"/)?.[1] ?? "");
const initJson = template.match(/<script id="__jac_init__"[\s\S]*?<\/script>/)?.[0];
if (clientJs === "/" || stylesCss === "/" || !initJson) throw new Error("Unexpected Jac build output: could not find the client bundle, stylesheet or init script.");

const shellFor = ({ title, robots }) => `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${ROUTES["/"].description}">
<meta name="robots" content="${robots}">
<meta name="author" content="Sahan Udayanga">
<meta name="theme-color" content="#0f172a">
<meta name="application-name" content="ProtoMCP">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48.png">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/mcp-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="stylesheet" href="${stylesCss}">
<link rel="modulepreload" href="${clientJs}">
</head>
<body>
<div id="root"></div>
${initJson}
<script type="module" src="${clientJs}"></script>
</body>
</html>
`;
// Page shell (crawled routes are rendered from this) and the app-only shell (/playground/*, never indexed).
const pageShell = shellFor({ title: "ProtoMCP", robots: "index, follow" });
writeFileSync(join(out, "app.html"), shellFor({ title: "ProtoMCP Playground", robots: "noindex, nofollow" }));

// ── 2. serve + render ────────────────────────────────────────────────────────
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url || "/").split("?")[0]);
  let file = join(out, path);
  if (!file.startsWith(out)) return res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  const isAsset = existsSync(file) && statSync(file).isFile();
  if (!isAsset) {
    // Any page route is answered with the SPA shell, exactly like the production rewrite.
    res.writeHead(200, { "content-type": MIME[".html"] }).end(pageShell);
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

async function launch() {
  const common = { headless: true, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"] };
  if (process.env.CHROME_PATH) return puppeteer.launch({ ...common, executablePath: process.env.CHROME_PATH });
  const { default: chromium } = await import("@sparticuz/chromium");
  return puppeteer.launch({ args: [...chromium.args, "--no-sandbox"], executablePath: await chromium.executablePath(), headless: "shell" });
}

const browser = await launch();
const NOT_FOUND_ROUTE = "/__not-found__";
const pages = [...Object.keys(ROUTES), NOT_FOUND_ROUTE];
const rendered = new Map();
const problems = [];

try {
  for (const route of pages) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e.stack || e).split("\n").slice(0, 4).join(" | ")));
    page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
    page.on("requestfailed", (r) => errors.push(`request failed: ${r.url()}`));
    await page.setViewport({ width: 1280, height: 900 });
    const expected = metaFor(route).title;
    await page.goto(base + route, { waitUntil: "networkidle0", timeout: 60_000 });
    await page.waitForFunction((t) => document.title === t && document.querySelector("#root")?.children.length > 0, { timeout: 20_000 }, expected).catch(() => problems.push(`${route}: did not render with title "${expected}" `));
    await new Promise((r) => setTimeout(r, 250));

    const html = await page.evaluate(() => {
      // Scripts injected at runtime would be injected a second time when the page boots.
      document.querySelectorAll('script[src*="googletagmanager"], script[data-protomcp-ld="runtime"]').forEach((n) => n.remove());
      return "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
    });
    const info = await page.evaluate(() => ({
      title: document.title,
      h1: document.querySelectorAll("h1").length,
      canonical: document.querySelector('link[rel="canonical"]')?.href,
      desc: document.querySelector('meta[name="description"]')?.content,
      robots: document.querySelector('meta[name="robots"]')?.content,
      ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
      words: (document.body.innerText || "").split(/\s+/).filter(Boolean).length,
    }));
    await page.close();

    const m = metaFor(route);
    if (info.title !== m.title) problems.push(`${route}: title "${info.title}" != "${m.title}"`);
    if (route !== NOT_FOUND_ROUTE) {
      if (info.h1 < 1) problems.push(`${route}: no <h1> rendered`);
      if (info.words < 60) problems.push(`${route}: only ${info.words} words rendered`);
      const wantCanon = SITE_URL + (route === "/" ? "/" : route);
      if (info.canonical !== wantCanon) problems.push(`${route}: canonical ${info.canonical} != ${wantCanon}`);
      if (!/index/.test(info.robots || "") || /noindex/.test(info.robots || "")) problems.push(`${route}: robots is "${info.robots}"`);
      if (!info.ld.length) problems.push(`${route}: no JSON-LD`);
      for (const j of info.ld) {
        try {
          JSON.parse(j);
        } catch {
          problems.push(`${route}: invalid JSON-LD`);
        }
      }
    }
    for (const e of errors) problems.push(`${route}: ${e}`);
    rendered.set(route, { html, info });
  }
} finally {
  await browser.close();
  server.close();
}

if (problems.length) {
  console.error("\nPrerender failed:\n - " + problems.join("\n - "));
  process.exit(1);
}

// ── 3. write ─────────────────────────────────────────────────────────────────
for (const [route, { html }] of rendered) {
  if (route === NOT_FOUND_ROUTE) writeFileSync(join(out, "404.html"), html);
  else if (route === "/") writeFileSync(join(out, "index.html"), html);
  else {
    mkdirSync(join(out, route), { recursive: true });
    writeFileSync(join(out, route, "index.html"), html);
  }
}
const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  join(out, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    Object.entries(ROUTES).map(([p, r]) => `  <url><loc>${SITE_URL}${p === "/" ? "/" : p}</loc><lastmod>${today}</lastmod><priority>${r.priority}</priority></url>`).join("\n") +
    `\n</urlset>\n`,
);

console.log(`\nPrerendered ${rendered.size} pages into ${out}`);
for (const [route, { info }] of rendered) console.log(`  ${route.padEnd(28)} ${String(info.words).padStart(5)} words  ${info.ld.length} JSON-LD  ${info.title}`);
const size = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
console.log(`Site size: ${(size(out) / 1024 / 1024).toFixed(2)} MB`);
