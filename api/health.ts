/** GET /api/health – liveness probe. */
import { json } from "../server/http.js";

export default {
  fetch(): Response {
    return json({ ok: true, service: "protomcp", commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null, time: new Date().toISOString() });
  },
};
