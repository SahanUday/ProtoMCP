/**
 * Browser-side ReAct loop for Agent Mode.
 *
 * Each model turn is one stateless call to /api/llm; tool calls go through /api/proxy. Because the
 * loop lives in the browser, "approve each tool call" is just an awaited promise, and the user's
 * API key only ever travels to the model provider for the duration of a single request.
 *
 * Events emitted to the UI keep the shapes the trace panel already understands:
 *   llm_call_start, thought, tool_call, tool_result, pending_confirmation, confirmation_resolved,
 *   response_chunk, steps_done, usage, llm_response, final_response, error
 */
import { LLM_ENDPOINT, proxyCall, rpcMessage } from "./api.js";

const MAX_TOOL_RESULT_CHARS = 24000;
const DEFAULT_SYSTEM = "You are a helpful assistant that can use tools to help answer questions. When using tools, always explain what you're doing and why.";
const TOOL_PRIMER =
  "\n\nYou can call tools exposed by the user's connected MCP servers. Call a tool only when it helps, " +
  "read its result carefully, and finish with a clear final answer for the user.";

const slug = (s, max) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, max) || "x";

/** Build the tool list sent to the model plus a lookup back to the real server/tool. */
export function buildToolRegistry(connections) {
  const registry = new Map();
  const tools = [];
  for (const conn of connections || []) {
    for (const tool of conn.tools || []) {
      // Providers only allow [a-zA-Z0-9_-]{1,64}, so MCP tool names are aliased.
      let alias = `${slug(conn.name, 20)}__${slug(tool.name, 40)}`;
      for (let n = 2; registry.has(alias); n++) alias = `${alias.slice(0, 60)}_${n}`;
      registry.set(alias, { conn, toolName: tool.name });
      tools.push({
        name: alias,
        description: `[${conn.name}] ${tool.description || ""}`.trim(),
        inputSchema: tool.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema : { type: "object", properties: {} },
      });
    }
  }
  return { registry, tools };
}

function toolResultText(msg) {
  if (!msg) return "Tool error: no response from the MCP server.";
  if (msg.error) return "Tool error: " + (typeof msg.error === "string" ? msg.error : msg.error.message || JSON.stringify(msg.error));
  const result = msg.result === undefined ? msg : msg.result;
  let text;
  if (result && Array.isArray(result.content) && result.content.every((c) => c && c.type === "text")) {
    text = result.content.map((c) => c.text).join("\n");
    if (result.isError) text = "Tool error: " + text;
  } else {
    text = typeof result === "string" ? result : JSON.stringify(result);
  }
  return text.length > MAX_TOOL_RESULT_CHARS ? text.slice(0, MAX_TOOL_RESULT_CHARS) + "\n…[truncated]" : text;
}

async function* readNdjson(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          yield JSON.parse(line);
        } catch {
          /* ignore malformed line */
        }
      }
    }
    if (buf.trim()) {
      try {
        yield JSON.parse(buf);
      } catch {
        /* ignore */
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/**
 * Create a controllable agent run.
 *
 * @param {object} o
 * @param {object} o.llmConfig      {provider, model, apiKey, baseUrl, temperature, maxTokens, systemPrompt, maxIterations, confirmMode}
 * @param {string} o.message        the user's new message
 * @param {Array}  o.history        prior [{role, content}] chat turns (non-user/assistant roles are ignored)
 * @param {Array}  o.connections    [{id, name, url, transport, tools, headers}]
 * @param {(event: object) => void} o.emit
 * @param {() => void} [o.clearStreaming]  called when streamed text turns out to be a "thought"
 */
export function createAgentRun(o) {
  const fetchImpl = o.fetchImpl || fetch;
  const abortController = new AbortController();
  const signal = abortController.signal;
  let confirmResolver = null;

  const emit = (type, data) => o.emit({ type, timestamp: Date.now(), data });
  const cfg = o.llmConfig || {};
  const maxIterations = Math.max(1, Math.min(Number(cfg.maxIterations) || 10, 50));

  const settle = (approved) => {
    if (confirmResolver) {
      const r = confirmResolver;
      confirmResolver = null;
      r(approved);
    }
  };

  async function callTool(entry, args) {
    const result = await proxyCall(
      {
        url: entry.conn.url,
        transport: entry.conn.transport,
        headers: entry.conn.headers,
        body: { jsonrpc: "2.0", id: "agent-" + Math.random().toString(36).slice(2, 10), method: "tools/call", params: { name: entry.toolName, arguments: args } },
      },
      fetchImpl,
      signal,
    );
    if (!result.ok) return "Tool error: " + (result.error || "request failed");
    return toolResultText(rpcMessage(result));
  }

  async function start() {
    const { registry, tools } = buildToolRegistry(o.connections);
    const messages = (o.history || [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content)
      .map((m) => ({ role: m.role, content: m.content }));
    messages.push({ role: "user", content: o.message });

    try {
      for (let iteration = 1; iteration <= maxIterations; iteration++) {
        if (signal.aborted) return;
        emit("llm_call_start", { model: cfg.model || "unknown", iteration, toolCount: tools.length });

        const res = await fetchImpl(LLM_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            provider: cfg.provider || "openai",
            model: cfg.model,
            apiKey: cfg.apiKey,
            baseUrl: cfg.baseUrl || undefined,
            temperature: cfg.temperature,
            maxTokens: cfg.maxTokens,
            system: (cfg.systemPrompt || DEFAULT_SYSTEM) + (tools.length ? TOOL_PRIMER : ""),
            messages,
            tools,
          }),
        });
        if (!res.ok || !res.body) {
          let msg = `The server returned HTTP ${res.status}.`;
          try {
            msg = (await res.json()).error || msg;
          } catch {
            /* keep default */
          }
          emit("error", { error: msg, errorKind: res.status === 429 ? "rate_limit" : "generic" });
          return;
        }

        let text = "";
        let finishReason = "stop";
        let usage = null;
        const calls = [];
        for await (const ev of readNdjson(res.body)) {
          if (signal.aborted) return;
          if (ev.t === "text") {
            text += ev.d;
            emit("response_chunk", { content: ev.d });
          } else if (ev.t === "tool_call") {
            calls.push(ev);
          } else if (ev.t === "usage") {
            usage = { prompt_tokens: ev.prompt, completion_tokens: ev.completion, total_tokens: ev.prompt + ev.completion };
            emit("usage", { usage });
          } else if (ev.t === "done") {
            finishReason = ev.finishReason;
          } else if (ev.t === "error") {
            if (o.clearStreaming) o.clearStreaming();
            emit("error", { error: ev.message, errorKind: ev.kind });
            return;
          }
        }
        emit("llm_response", { finish_reason: finishReason, usage: usage || undefined });

        if (calls.length === 0) {
          emit("steps_done", { iterations: iteration });
          emit("final_response", { content: text || "(The model returned an empty response.)" });
          return;
        }

        // Streamed text that precedes tool calls is the model "thinking out loud", not the answer.
        if (o.clearStreaming) o.clearStreaming();
        if (text.trim()) emit("thought", { content: text, iteration });
        messages.push({ role: "assistant", content: text, toolCalls: calls.map((c) => ({ id: c.id, name: c.name, arguments: c.arguments })) });

        for (const call of calls) {
          if (signal.aborted) return;
          const entry = registry.get(call.name);
          const display = entry ? entry.toolName : call.name;
          const server = entry ? entry.conn.name : "unknown";
          emit("tool_call", { id: call.id, name: display, arguments: call.arguments, server, iteration });

          let result;
          if (!entry) {
            result = `Unknown tool '${call.name}'. Use one of the tools provided.`;
          } else {
            let approved = true;
            if (cfg.confirmMode) {
              emit("pending_confirmation", { tool_name: display, arguments: call.arguments, server_name: server });
              approved = await new Promise((resolve) => {
                confirmResolver = resolve;
                if (signal.aborted) settle(false);
              });
              emit("confirmation_resolved", {});
              if (signal.aborted) return;
            }
            result = approved ? await callTool(entry, call.arguments) : `Tool call '${display}' was denied by the user. Do not retry this tool.`;
          }
          emit("tool_result", { id: call.id, name: display, result, iteration });
          messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: result });
        }
      }
      emit("steps_done", { iterations: maxIterations });
      emit("error", { error: `Stopped after ${maxIterations} steps without a final answer. Raise "Max iterations" in the agent settings to allow more.`, errorKind: "generic" });
    } catch (e) {
      if (signal.aborted || (e && e.name === "AbortError")) return;
      if (o.clearStreaming) o.clearStreaming();
      emit("error", { error: e && e.message ? e.message : String(e), errorKind: "generic" });
    }
  }

  return {
    start,
    approve: () => settle(true),
    deny: () => settle(false),
    abort: () => {
      abortController.abort();
      settle(false);
    },
  };
}
