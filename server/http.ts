/** Small shared helpers for the serverless handlers. */
import { clientIp, rateLimit } from "./ratelimit.js";

export const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } as const;

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

/** Browsers must call from our own origin. (Non-browser clients send no Origin header.) */
export function sameOriginOrNone(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
    if (o.host === host) return true;
    return o.hostname === "localhost" || o.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export async function readJsonBody(req: Request, maxBytes: number): Promise<{ ok: true; value: unknown } | { ok: false; res: Response }> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > maxBytes) return { ok: false, res: json({ error: "Request body too large." }, 413) };
  const text = await req.text();
  if (text.length > maxBytes) return { ok: false, res: json({ error: "Request body too large." }, 413) };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, res: json({ error: "Body must be valid JSON." }, 400) };
  }
}

/** Common gate: POST only, same-origin, rate limited. Returns a Response to short-circuit, or null. */
export function guard(req: Request, name: string, limit: number, windowMs = 60_000): Response | null {
  if (req.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405, { allow: "POST" });
  if (!sameOriginOrNone(req)) return json({ error: "Cross-origin requests are not allowed." }, 403);
  const rl = rateLimit(`${name}:${clientIp(req)}`, limit, windowMs);
  if (!rl.ok) return json({ error: "Rate limit exceeded. Slow down and retry shortly." }, 429, { "retry-after": String(rl.retryAfterSec) });
  return null;
}
