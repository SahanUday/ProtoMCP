/**
 * Stateless, single-step LLM relay.
 *
 * The browser owns the ReAct loop; each call to `/api/llm` is exactly one model turn.
 * The user's API key is forwarded to the provider for that call only: it is never stored,
 * logged or cached. Output is NDJSON, one event per line:
 *   {t:"text", d}                      streamed assistant text
 *   {t:"tool_call", id, name, arguments}
 *   {t:"usage", prompt, completion}
 *   {t:"done", finishReason}
 *   {t:"error", kind, message}         kind: auth | rate_limit | model_not_found | generic
 *
 * Two wire formats cover every supported provider:
 *   - OpenAI-compatible chat completions: OpenAI, Groq, Together, Google Gemini (its OpenAI
 *     compatibility endpoint) and "custom" base URLs.
 *   - Anthropic Messages API.
 */
import { assertPublicUrl, BlockedUrlError } from "./ssrf.js";
import { sseEvents } from "./sse.js";

export interface ToolDef {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }> }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface LlmRequest {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  system?: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
}

export type LlmEvent =
  | { t: "text"; d: string }
  | { t: "tool_call"; id: string; name: string; arguments: Record<string, unknown> }
  | { t: "usage"; prompt: number; completion: number }
  | { t: "done"; finishReason: string }
  | { t: "error"; kind: "auth" | "rate_limit" | "model_not_found" | "generic"; message: string };

const OPENAI_COMPAT_BASES: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  groq: "https://api.groq.com/openai/v1",
  together: "https://api.together.xyz/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
};

export const SUPPORTED_PROVIDERS = [...Object.keys(OPENAI_COMPAT_BASES), "anthropic", "custom"];

export function validateLlmRequest(input: unknown): { ok: true; req: LlmRequest } | { ok: false; error: string } {
  const r = input as Partial<LlmRequest> | null;
  if (!r || typeof r !== "object") return { ok: false, error: "Body must be a JSON object." };
  if (typeof r.provider !== "string" || !SUPPORTED_PROVIDERS.includes(r.provider)) {
    return { ok: false, error: `provider must be one of: ${SUPPORTED_PROVIDERS.join(", ")}.` };
  }
  if (typeof r.model !== "string" || !r.model.trim() || r.model.length > 200) return { ok: false, error: "model is required." };
  if (typeof r.apiKey !== "string" || !r.apiKey.trim()) return { ok: false, error: "An API key is required." };
  if (r.provider === "custom" && (typeof r.baseUrl !== "string" || !r.baseUrl)) return { ok: false, error: "baseUrl is required for the custom provider." };
  if (!Array.isArray(r.messages) || r.messages.length === 0 || r.messages.length > 400) return { ok: false, error: "messages must be a non-empty array." };
  if (r.tools !== undefined && (!Array.isArray(r.tools) || r.tools.length > 256)) return { ok: false, error: "tools must be an array (max 256)." };
  return {
    ok: true,
    req: {
      provider: r.provider,
      model: r.model.trim(),
      apiKey: r.apiKey.trim(),
      baseUrl: r.baseUrl,
      temperature: typeof r.temperature === "number" ? r.temperature : undefined,
      maxTokens: typeof r.maxTokens === "number" ? Math.min(Math.max(1, Math.floor(r.maxTokens)), 32_000) : 4096,
      system: typeof r.system === "string" ? r.system : undefined,
      messages: r.messages as ChatMessage[],
      tools: (r.tools ?? []) as ToolDef[],
    },
  };
}

function errorKind(status: number): "auth" | "rate_limit" | "model_not_found" | "generic" {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status === 404) return "model_not_found";
  return "generic";
}

async function providerError(res: Response): Promise<LlmEvent> {
  const text = (await res.text().catch(() => "")).slice(0, 2000);
  let message = text;
  try {
    const j = JSON.parse(text);
    message = j?.error?.message ?? j?.[0]?.error?.message ?? j?.message ?? text;
  } catch {
    /* keep raw text */
  }
  return { t: "error", kind: errorKind(res.status), message: `${res.status} ${res.statusText}: ${message || "request failed"}`.trim() };
}

const safeJson = (s: string): Record<string, unknown> => {
  if (!s.trim()) return {};
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : { value: v };
  } catch {
    return { _raw: s };
  }
};

// ── OpenAI-compatible ─────────────────────────────────────────────────────────

function toOpenAiMessages(req: LlmRequest): unknown[] {
  const out: unknown[] = [];
  if (req.system) out.push({ role: "system", content: req.system });
  for (const m of req.messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
    else if (m.role === "tool") out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
    else {
      const msg: Record<string, unknown> = { role: "assistant", content: m.content || null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) } }));
      }
      out.push(msg);
    }
  }
  return out;
}

export async function* openAiCompatible(req: LlmRequest, fetchFn: typeof fetch, validate: (u: string) => Promise<unknown>): AsyncGenerator<LlmEvent> {
  const base = (req.provider === "custom" ? req.baseUrl! : OPENAI_COMPAT_BASES[req.provider]!).replace(/\/+$/, "");
  await validate(base);
  const model = req.provider === "google" ? req.model.replace(/^(gemini\/|models\/)/, "") : req.model;
  const reasoning = req.provider === "openai" && /^(o\d|gpt-5)/.test(model);

  const body: Record<string, unknown> = {
    model,
    messages: toOpenAiMessages(req),
    stream: true,
    stream_options: { include_usage: true },
  };
  if (req.provider === "openai") body.max_completion_tokens = req.maxTokens;
  else body.max_tokens = req.maxTokens;
  if (req.temperature !== undefined && !reasoning) body.temperature = req.temperature;
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description ?? "", parameters: t.inputSchema ?? { type: "object", properties: {} } },
    }));
  }

  const res = await fetchFn(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${req.apiKey}` },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok || !res.body) return void (yield await providerError(res));

  const calls = new Map<number, { id: string; name: string; args: string }>();
  let finish = "stop";
  for await (const ev of sseEvents(res.body)) {
    if (ev.data === "[DONE]") break;
    let chunk: any;
    try {
      chunk = JSON.parse(ev.data);
    } catch {
      continue;
    }
    if (chunk.error) {
      yield { t: "error", kind: "generic", message: chunk.error.message ?? JSON.stringify(chunk.error) };
      return;
    }
    if (chunk.usage) yield { t: "usage", prompt: chunk.usage.prompt_tokens ?? 0, completion: chunk.usage.completion_tokens ?? 0 };
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta ?? {};
    if (typeof delta.content === "string" && delta.content) yield { t: "text", d: delta.content };
    for (const tc of delta.tool_calls ?? []) {
      const idx = tc.index ?? 0;
      const cur = calls.get(idx) ?? { id: "", name: "", args: "" };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.name += tc.function.name;
      if (tc.function?.arguments) cur.args += tc.function.arguments;
      calls.set(idx, cur);
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  for (const [idx, c] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
    yield { t: "tool_call", id: c.id || `call_${idx}`, name: c.name, arguments: safeJson(c.args) };
  }
  yield { t: "done", finishReason: calls.size ? "tool_calls" : finish };
}

// ── Anthropic ─────────────────────────────────────────────────────────────────

function toAnthropicMessages(req: LlmRequest): unknown[] {
  const out: Array<{ role: string; content: unknown[] }> = [];
  const push = (role: string, block: unknown) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(block);
    else out.push({ role, content: [block] });
  };
  for (const m of req.messages) {
    if (m.role === "user") push("user", { type: "text", text: m.content });
    else if (m.role === "tool") push("user", { type: "tool_result", tool_use_id: m.toolCallId, content: m.content });
    else {
      if (m.content) push("assistant", { type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) push("assistant", { type: "tool_use", id: c.id, name: c.name, input: c.arguments ?? {} });
    }
  }
  return out;
}

export async function* anthropic(req: LlmRequest, fetchFn: typeof fetch): AsyncGenerator<LlmEvent> {
  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.maxTokens,
    messages: toAnthropicMessages(req),
    stream: true,
  };
  if (req.system) body.system = req.system;
  if (req.temperature !== undefined) body.temperature = Math.min(1, Math.max(0, req.temperature));
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({ name: t.name, description: t.description ?? "", input_schema: t.inputSchema ?? { type: "object", properties: {} } }));
  }

  const res = await fetchFn("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": req.apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok || !res.body) return void (yield await providerError(res));

  const blocks = new Map<number, { kind: string; id: string; name: string; json: string }>();
  let prompt = 0;
  let completion = 0;
  let stop = "end_turn";
  const calls: Array<{ id: string; name: string; json: string }> = [];

  for await (const ev of sseEvents(res.body)) {
    let d: any;
    try {
      d = JSON.parse(ev.data);
    } catch {
      continue;
    }
    switch (d.type) {
      case "message_start":
        prompt = (d.message?.usage?.input_tokens ?? 0) + (d.message?.usage?.cache_read_input_tokens ?? 0) + (d.message?.usage?.cache_creation_input_tokens ?? 0);
        completion = d.message?.usage?.output_tokens ?? 0;
        break;
      case "content_block_start": {
        const cb = d.content_block ?? {};
        blocks.set(d.index, { kind: cb.type, id: cb.id ?? "", name: cb.name ?? "", json: "" });
        break;
      }
      case "content_block_delta": {
        const b = blocks.get(d.index);
        if (d.delta?.type === "text_delta" && d.delta.text) yield { t: "text", d: d.delta.text };
        else if (d.delta?.type === "input_json_delta" && b) b.json += d.delta.partial_json ?? "";
        break;
      }
      case "content_block_stop": {
        const b = blocks.get(d.index);
        if (b?.kind === "tool_use") calls.push({ id: b.id, name: b.name, json: b.json });
        break;
      }
      case "message_delta":
        if (d.delta?.stop_reason) stop = d.delta.stop_reason;
        if (d.usage?.output_tokens !== undefined) completion = d.usage.output_tokens;
        break;
      case "error":
        yield { t: "error", kind: d.error?.type === "rate_limit_error" ? "rate_limit" : d.error?.type === "authentication_error" ? "auth" : "generic", message: d.error?.message ?? "Anthropic stream error" };
        return;
    }
  }
  yield { t: "usage", prompt, completion };
  for (const c of calls) yield { t: "tool_call", id: c.id, name: c.name, arguments: safeJson(c.json) };
  yield { t: "done", finishReason: calls.length ? "tool_calls" : stop };
}

// ── Entry ─────────────────────────────────────────────────────────────────────

export interface LlmDeps {
  fetchFn?: typeof fetch;
  validateUrl?: (u: string) => Promise<unknown>;
}

export function streamLlm(req: LlmRequest, deps: LlmDeps = {}): ReadableStream<Uint8Array> {
  const fetchFn = deps.fetchFn ?? fetch;
  const validate = deps.validateUrl ?? ((u: string) => assertPublicUrl(u));
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (e: LlmEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        const gen = req.provider === "anthropic" ? anthropic(req, fetchFn) : openAiCompatible(req, fetchFn, validate);
        for await (const e of gen) write(e);
      } catch (e) {
        const err = e as Error;
        if (e instanceof BlockedUrlError) write({ t: "error", kind: "generic", message: err.message });
        else if (err.name === "TimeoutError") write({ t: "error", kind: "generic", message: "The model provider timed out." });
        else write({ t: "error", kind: "generic", message: err.message || "Unexpected error talking to the model provider." });
      } finally {
        controller.close();
      }
    },
  });
}
