import { afterAll, describe, expect, test } from "bun:test";
import { streamLlm, validateLlmRequest, type LlmEvent, type LlmRequest } from "../server/llm.js";
import { allowAll, serve, sse } from "./helpers.js";

const stoppers: Array<() => void> = [];
afterAll(() => stoppers.forEach((s) => s()));

async function collect(stream: ReadableStream<Uint8Array>): Promise<LlmEvent[]> {
  const text = await new Response(stream).text();
  return text.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

const base: LlmRequest = {
  provider: "openai", model: "gpt-4o-mini", apiKey: "sk-test", maxTokens: 100, temperature: 0.5, system: "be nice",
  messages: [
    { role: "user", content: "hi" },
    { role: "assistant", content: "calling", toolCalls: [{ id: "c1", name: "srv__echo", arguments: { a: 1 } }] },
    { role: "tool", toolCallId: "c1", name: "srv__echo", content: "ok" },
  ],
  tools: [{ name: "srv__echo", description: "echo", inputSchema: { type: "object", properties: { a: { type: "number" } } } }],
};

describe("openai-compatible adapter", () => {
  let lastReq: { url: string; headers: Headers; body: any } | undefined;
  const srv = serve(async (req) => {
    lastReq = { url: req.url, headers: req.headers, body: await req.json() };
    if (req.headers.get("authorization") === "Bearer bad") return new Response(JSON.stringify({ error: { message: "Incorrect API key" } }), { status: 401, statusText: "Unauthorized" });
    if (lastReq.body.model === "ghost") return new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 });
    const toolMode = lastReq.body.tools && lastReq.body.model === "tooler";
    const chunks = toolMode
      ? [
          { choices: [{ delta: { content: "Let me check. " } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_a", function: { name: "srv__ec", arguments: '{"a"' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "ho", arguments: ":2}" } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 1, id: "call_b", function: { name: "srv__other", arguments: "" } }] } }] },
          { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
          { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } },
        ]
      : [{ choices: [{ delta: { content: "Hel" } }] }, { choices: [{ delta: { content: "lo" } }] }, { choices: [{ delta: {}, finish_reason: "stop" }] }, { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } }];
    return new Response(sse(...chunks.map((data) => ({ data })), { data: "[DONE]" }), { headers: { "content-type": "text/event-stream" } });
  });
  stoppers.push(srv.stop);
  const req = (over: Partial<LlmRequest>): LlmRequest => ({ ...base, provider: "custom", baseUrl: `${srv.url}/v1`, ...over });
  const run = (r: LlmRequest) => collect(streamLlm(r, { validateUrl: allowAll }));

  test("streams text and usage", async () => {
    const ev = await run(req({}));
    expect(ev.filter((e) => e.t === "text").map((e: any) => e.d).join("")).toBe("Hello");
    expect(ev).toContainEqual({ t: "usage", prompt: 5, completion: 2 });
    expect(ev.at(-1)).toEqual({ t: "done", finishReason: "stop" });
  });

  test("sends a correct OpenAI request body", async () => {
    await run(req({}));
    expect(lastReq!.url).toEndWith("/v1/chat/completions");
    expect(lastReq!.headers.get("authorization")).toBe("Bearer sk-test");
    const b = lastReq!.body;
    expect(b.stream).toBe(true);
    expect(b.messages[0]).toEqual({ role: "system", content: "be nice" });
    expect(b.messages[2].tool_calls[0]).toEqual({ id: "c1", type: "function", function: { name: "srv__echo", arguments: '{"a":1}' } });
    expect(b.messages[3]).toEqual({ role: "tool", tool_call_id: "c1", content: "ok" });
    expect(b.tools[0].function.name).toBe("srv__echo");
    expect(b.max_tokens).toBe(100);
    expect(b.temperature).toBe(0.5);
  });

  test("assembles fragmented parallel tool calls", async () => {
    const ev = await run(req({ model: "tooler" }));
    const calls = ev.filter((e) => e.t === "tool_call");
    expect(calls).toEqual([
      { t: "tool_call", id: "call_a", name: "srv__echo", arguments: { a: 2 } },
      { t: "tool_call", id: "call_b", name: "srv__other", arguments: {} },
    ]);
    expect(ev.at(-1)).toEqual({ t: "done", finishReason: "tool_calls" });
  });

  test.each([
    ["bad key", { apiKey: "bad" }, "auth", "Incorrect API key"],
    ["unknown model", { model: "ghost" }, "model_not_found", "model not found"],
  ])("maps %s to a typed error", async (_n, over, kind, msg) => {
    const ev = await run(req(over as Partial<LlmRequest>));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ t: "error", kind });
    expect((ev[0] as any).message).toContain(msg);
  });

  test("openai reasoning models get max_completion_tokens and no temperature", async () => {
    const calls: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls.push(JSON.parse(init.body as string));
      return new Response(sse({ data: "[DONE]" }));
    }) as unknown as typeof fetch;
    await collect(streamLlm({ ...base, provider: "openai", model: "o3-mini" }, { fetchFn: f, validateUrl: allowAll }));
    expect(calls[0].max_completion_tokens).toBe(100);
    expect(calls[0].temperature).toBeUndefined();
    expect(calls[0].max_tokens).toBeUndefined();
  });

  test("google: strips gemini/ prefix and uses the OpenAI-compat endpoint", async () => {
    const urls: string[] = [];
    const models: string[] = [];
    const f = (async (u: string, init: RequestInit) => {
      urls.push(u);
      models.push(JSON.parse(init.body as string).model);
      return new Response(sse({ data: "[DONE]" }));
    }) as unknown as typeof fetch;
    await collect(streamLlm({ ...base, provider: "google", model: "gemini/gemini-2.0-flash" }, { fetchFn: f, validateUrl: allowAll }));
    expect(urls[0]).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(models[0]).toBe("gemini-2.0-flash");
  });

  test("custom base URL goes through the SSRF validator", async () => {
    const ev = await collect(
      streamLlm({ ...base, provider: "custom", baseUrl: "http://169.254.169.254/v1" }, {
        validateUrl: async () => { throw new (await import("../server/ssrf.js")).BlockedUrlError("no private hosts"); },
      }),
    );
    expect(ev).toEqual([{ t: "error", kind: "generic", message: "no private hosts" }]);
  });
});

describe("anthropic adapter", () => {
  test("streams text, assembles tool_use input and reports usage", async () => {
    let sent: { url: string; headers: Headers; body: any } | undefined;
    const f = (async (url: string, init: RequestInit) => {
      sent = { url, headers: new Headers(init.headers), body: JSON.parse(init.body as string) };
      return new Response(
        sse(
          { event: "message_start", data: { type: "message_start", message: { usage: { input_tokens: 20, output_tokens: 1 } } } },
          { event: "content_block_start", data: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
          { event: "content_block_delta", data: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Checking" } } },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
          { event: "content_block_start", data: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "srv__echo", input: {} } } },
          { event: "content_block_delta", data: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"a":' } } },
          { event: "content_block_delta", data: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "3}" } } },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 1 } },
          { event: "message_delta", data: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 15 } } },
          { event: "message_stop", data: { type: "message_stop" } },
        ),
        { headers: { "content-type": "text/event-stream" } },
      );
    }) as unknown as typeof fetch;
    const ev = await collect(streamLlm({ ...base, provider: "anthropic", model: "claude-sonnet-5-5" }, { fetchFn: f }));
    expect(ev).toEqual([
      { t: "text", d: "Checking" },
      { t: "usage", prompt: 20, completion: 15 },
      { t: "tool_call", id: "toolu_1", name: "srv__echo", arguments: { a: 3 } },
      { t: "done", finishReason: "tool_calls" },
    ]);
    expect(sent!.url).toBe("https://api.anthropic.com/v1/messages");
    expect(sent!.headers.get("x-api-key")).toBe("sk-test");
    expect(sent!.headers.get("anthropic-version")).toBe("2023-06-01");
    expect(sent!.body.system).toBe("be nice");
    // user, assistant(text+tool_use), user(tool_result) – roles must alternate
    expect(sent!.body.messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(sent!.body.messages[1].content[1]).toEqual({ type: "tool_use", id: "c1", name: "srv__echo", input: { a: 1 } });
    expect(sent!.body.messages[2].content[0]).toEqual({ type: "tool_result", tool_use_id: "c1", content: "ok" });
    expect(sent!.body.tools[0].input_schema.type).toBe("object");
  });

  test("merges consecutive tool results into one user turn", async () => {
    let body: any;
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(init.body as string); return new Response(sse()); }) as unknown as typeof fetch;
    await collect(streamLlm({
      ...base, provider: "anthropic", model: "m",
      messages: [
        { role: "user", content: "x" },
        { role: "assistant", content: "", toolCalls: [{ id: "a", name: "t", arguments: {} }, { id: "b", name: "t", arguments: {} }] },
        { role: "tool", toolCallId: "a", name: "t", content: "1" },
        { role: "tool", toolCallId: "b", name: "t", content: "2" },
      ],
    }, { fetchFn: f }));
    expect(body.messages).toHaveLength(3);
    expect(body.messages[2].content).toHaveLength(2);
  });

  test("401 -> auth error", async () => {
    const f = (async () => new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), { status: 401 })) as unknown as typeof fetch;
    const ev = await collect(streamLlm({ ...base, provider: "anthropic", model: "m" }, { fetchFn: f }));
    expect(ev[0]).toMatchObject({ t: "error", kind: "auth" });
    expect((ev[0] as any).message).toContain("invalid x-api-key");
  });
});

describe("validateLlmRequest", () => {
  test("rejects bad input", () => {
    expect(validateLlmRequest(null).ok).toBe(false);
    expect(validateLlmRequest({ ...base, provider: "nope" }).ok).toBe(false);
    expect(validateLlmRequest({ ...base, apiKey: " " }).ok).toBe(false);
    expect(validateLlmRequest({ ...base, messages: [] }).ok).toBe(false);
    expect(validateLlmRequest({ ...base, provider: "custom" }).ok).toBe(false);
  });
  test("clamps maxTokens", () => {
    const v = validateLlmRequest({ ...base, maxTokens: 10_000_000 });
    expect(v.ok && v.req.maxTokens).toBe(32_000);
  });
});
