// @ts-nocheck – exercises plain-JS client modules whose JSDoc-inferred types are narrower than the test doubles
import { describe, expect, test } from "bun:test";
// @ts-ignore plain JS module shared with the Jac client
import { buildToolRegistry, createAgentRun } from "../clientlib/agent_loop.js";
// @ts-ignore
import { authHeaders, proxyCall, rpcMessage } from "../clientlib/api.js";

const nd = (...evs: object[]) => new Response(evs.map((e) => JSON.stringify(e)).join("\n") + "\n");
const conn = { id: "c1", name: "Demo Server", url: "https://demo.test/mcp", transport: "streamable-http", headers: { Authorization: "Bearer t" }, tools: [{ name: "get.weather", description: "Weather", inputSchema: { type: "object", properties: { city: { type: "string" } } } }] };

function harness(script: Array<(body: any) => Response>, toolReply: (body: any) => any = () => ({ ok: true, streaming: false, data: { jsonrpc: "2.0", id: "x", result: { content: [{ type: "text", text: "sunny" }] } } }), cfg: object = {}) {
  const events: any[] = [];
  const llmBodies: any[] = [];
  const proxyBodies: any[] = [];
  let cleared = 0;
  let turn = 0;
  const fetchImpl = async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    if (url === "/api/llm") {
      llmBodies.push(body);
      return script[turn++]!(body);
    }
    proxyBodies.push(body);
    return new Response(JSON.stringify(toolReply(body)));
  };
  const run = createAgentRun({
    llmConfig: { provider: "openai", model: "m", apiKey: "k", maxIterations: 5, ...cfg },
    message: "weather in Paris?",
    history: [{ role: "user", content: "earlier" }, { role: "assistant", content: "ok" }, { role: "system", content: "an error banner" }],
    connections: [conn],
    emit: (e: any) => events.push(e),
    clearStreaming: () => cleared++,
    fetchImpl,
  });
  return { run, events, llmBodies, proxyBodies, types: () => events.map((e) => e.type), cleared: () => cleared };
}

describe("buildToolRegistry", () => {
  test("aliases names to provider-safe identifiers and keeps them unique", () => {
    const { registry, tools } = buildToolRegistry([conn, { ...conn, id: "c2" }]);
    expect(tools.map((t: any) => t.name)).toEqual(["demo_server__get_weather", "demo_server__get_weather_2"]);
    for (const t of tools) expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(registry.get("demo_server__get_weather").toolName).toBe("get.weather");
  });
});

describe("agent loop", () => {
  test("tool round trip then final answer", async () => {
    const h = harness([
      () => nd({ t: "text", d: "Let me look." }, { t: "tool_call", id: "call_1", name: "demo_server__get_weather", arguments: { city: "Paris" } }, { t: "usage", prompt: 10, completion: 5 }, { t: "done", finishReason: "tool_calls" }),
      () => nd({ t: "text", d: "It is " }, { t: "text", d: "sunny." }, { t: "usage", prompt: 20, completion: 4 }, { t: "done", finishReason: "stop" }),
    ]);
    await h.run.start();
    expect(h.types()).toEqual([
      "llm_call_start", "response_chunk", "usage", "llm_response", "thought", "tool_call", "tool_result",
      "llm_call_start", "response_chunk", "response_chunk", "usage", "llm_response", "steps_done", "final_response",
    ]);
    expect(h.cleared()).toBe(1);
    const tc = h.events.find((e) => e.type === "tool_call").data;
    expect(tc).toMatchObject({ name: "get.weather", server: "Demo Server", arguments: { city: "Paris" }, iteration: 1 });
    expect(h.events.find((e) => e.type === "tool_result").data.result).toBe("sunny");
    expect(h.events.at(-1).data.content).toBe("It is sunny.");
    // proxy call carried the right target, auth and real tool name
    expect(h.proxyBodies[0]).toMatchObject({ url: conn.url, headers: { Authorization: "Bearer t" }, body: { method: "tools/call", params: { name: "get.weather", arguments: { city: "Paris" } } } });
    // second model turn saw the assistant tool call and the tool result; error banner was filtered from history
    expect(h.llmBodies[0].messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(h.llmBodies[1].messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user", "assistant", "tool"]);
    expect(h.llmBodies[1].messages.at(-1)).toMatchObject({ role: "tool", toolCallId: "call_1", content: "sunny" });
    expect(h.llmBodies[0].tools[0].name).toBe("demo_server__get_weather");
    expect(h.llmBodies[0].system).toContain("MCP servers");
  });

  test("confirm mode: approve runs the tool, deny reports it to the model", async () => {
    for (const approve of [true, false]) {
      const h = harness(
        [
          () => nd({ t: "tool_call", id: "c", name: "demo_server__get_weather", arguments: {} }, { t: "done", finishReason: "tool_calls" }),
          () => nd({ t: "text", d: "done" }, { t: "done", finishReason: "stop" }),
        ],
        undefined,
        { confirmMode: true },
      );
      const p = h.run.start();
      await Bun.sleep(20);
      expect(h.types()).toContain("pending_confirmation");
      expect(h.proxyBodies).toHaveLength(0);
      approve ? h.run.approve() : h.run.deny();
      await p;
      expect(h.proxyBodies).toHaveLength(approve ? 1 : 0);
      const result = h.events.find((e) => e.type === "tool_result").data.result;
      expect(result).toBe(approve ? "sunny" : "Tool call 'get.weather' was denied by the user. Do not retry this tool.");
      expect(h.types()).toContain("confirmation_resolved");
    }
  });

  test("abort while waiting for confirmation stops cleanly with no further events", async () => {
    const h = harness([() => nd({ t: "tool_call", id: "c", name: "demo_server__get_weather", arguments: {} }, { t: "done", finishReason: "tool_calls" })], undefined, { confirmMode: true });
    const p = h.run.start();
    await Bun.sleep(20);
    h.run.abort();
    await p;
    expect(h.types().at(-1)).toBe("confirmation_resolved");
    expect(h.proxyBodies).toHaveLength(0);
  });

  test("provider error surfaces with its kind", async () => {
    const h = harness([() => nd({ t: "error", kind: "auth", message: "401 Unauthorized: bad key" })]);
    await h.run.start();
    expect(h.events.at(-1)).toMatchObject({ type: "error", data: { errorKind: "auth", error: "401 Unauthorized: bad key" } });
    expect(h.types()).not.toContain("final_response");
  });

  test("HTTP-level failure (rate limit) is reported", async () => {
    const h = harness([() => new Response(JSON.stringify({ error: "Rate limit exceeded." }), { status: 429 })]);
    await h.run.start();
    expect(h.events.at(-1)).toMatchObject({ type: "error", data: { errorKind: "rate_limit", error: "Rate limit exceeded." } });
  });

  test("unknown tool and tool errors are fed back to the model, not thrown", async () => {
    const h = harness(
      [
        () => nd({ t: "tool_call", id: "a", name: "nope", arguments: {} }, { t: "tool_call", id: "b", name: "demo_server__get_weather", arguments: {} }, { t: "done", finishReason: "tool_calls" }),
        () => nd({ t: "text", d: "ok" }, { t: "done", finishReason: "stop" }),
      ],
      () => ({ ok: false, status: 502, error: "HTTP Error 502", body: "" }),
    );
    await h.run.start();
    const results = h.events.filter((e) => e.type === "tool_result").map((e) => e.data.result);
    expect(results[0]).toContain("Unknown tool 'nope'");
    expect(results[1]).toBe("Tool error: HTTP Error 502");
    expect(h.types().at(-1)).toBe("final_response");
  });

  test("stops after maxIterations with a clear error", async () => {
    const loop = () => nd({ t: "tool_call", id: "x", name: "demo_server__get_weather", arguments: {} }, { t: "done", finishReason: "tool_calls" });
    const h = harness([loop, loop, loop], undefined, { maxIterations: 3 });
    await h.run.start();
    expect(h.events.filter((e) => e.type === "tool_call")).toHaveLength(3);
    expect(h.events.at(-1)).toMatchObject({ type: "error" });
    expect(h.events.at(-1).data.error).toContain("3 steps");
  });
});

describe("api helpers", () => {
  test("proxyCall normalises transport failures and bad JSON", async () => {
    expect(await proxyCall({ url: "u", body: {} }, async () => { throw new Error("offline"); })).toMatchObject({ ok: false });
    expect(await proxyCall({ url: "u", body: {} }, async () => new Response("<html>502</html>", { status: 502 }))).toMatchObject({ ok: false, status: 502 });
    expect(await proxyCall({ url: "u", body: {} }, async () => new Response(JSON.stringify({ error: "slow down" }), { status: 429 }))).toMatchObject({ ok: false, error: "slow down" });
  });
  test("rpcMessage handles both reply shapes", () => {
    expect(rpcMessage({ ok: true, streaming: true, events: [{ id: 1 }] })).toEqual({ id: 1 });
    expect(rpcMessage({ ok: true, streaming: false, data: { id: 2 } })).toEqual({ id: 2 });
    expect(rpcMessage({ ok: false })).toBeNull();
  });
  test("authHeaders", () => {
    expect(authHeaders({ type: "bearer", value: "x" })).toEqual({ Authorization: "Bearer x" });
    expect(authHeaders({ type: "apikey", value: "x", headerName: "K" })).toEqual({ K: "x" });
    expect(authHeaders({ type: "none", value: "x" })).toEqual({});
  });
});
