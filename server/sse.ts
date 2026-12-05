/** Minimal Server-Sent Events parser over a web ReadableStream. */
export interface SseEvent {
  event: string;
  data: string;
}

export async function* sseEvents(body: ReadableStream<Uint8Array>, maxBytes = 8 * 1024 * 1024): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let total = 0;
  let event = "";
  let data: string[] = [];

  const flush = (): SseEvent | null => {
    if (data.length === 0) {
      event = "";
      return null;
    }
    const out = { event: event || "message", data: data.join("\n") };
    event = "";
    data = [];
    return out;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error("SSE stream exceeded the size limit.");
      buf += decoder.decode(value, { stream: true });
      // A trailing "\r" might be the first half of "\r\n"; hold it back.
      const lines = buf.split(/\r\n|\n|\r(?!$)/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (line === "") {
          const ev = flush();
          if (ev) yield ev;
        } else if (line.startsWith(":")) {
          continue;
        } else {
          const idx = line.indexOf(":");
          const field = idx === -1 ? line : line.slice(0, idx);
          let val = idx === -1 ? "" : line.slice(idx + 1);
          if (val.startsWith(" ")) val = val.slice(1);
          if (field === "event") event = val;
          else if (field === "data") data.push(val);
        }
      }
    }
    if (buf.trim()) {
      // Unterminated final line.
      const idx = buf.indexOf(":");
      if (buf.startsWith("data") && idx !== -1) data.push(buf.slice(idx + 1).replace(/^ /, ""));
    }
    const last = flush();
    if (last) yield last;
  } finally {
    reader.cancel().catch(() => {});
  }
}
