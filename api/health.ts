/** GET /api/health – liveness probe. */
import { json } from "../server/http.js";

export default {
  fetch(): Response {
    return json({ ok: true, service: "protomcp", time: new Date().toISOString() });
  },
};
