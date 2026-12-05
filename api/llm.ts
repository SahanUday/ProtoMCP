/** POST /api/llm – one stateless LLM turn, streamed back as NDJSON. See server/llm.ts. */
import { guard, json, readJsonBody } from "../server/http.js";
import { streamLlm, validateLlmRequest, type LlmDeps } from "../server/llm.js";

export function createLlmApi(deps: LlmDeps = {}) {
  return {
    async fetch(req: Request): Promise<Response> {
      const blocked = guard(req, "llm", 40);
      if (blocked) return blocked;
      const body = await readJsonBody(req, 4 * 1024 * 1024);
      if (!body.ok) return body.res;
      const v = validateLlmRequest(body.value);
      if (!v.ok) return json({ error: v.error }, 400);
      return new Response(streamLlm(v.req, deps), {
        headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
      });
    },
  };
}

export default createLlmApi();
