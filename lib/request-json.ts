/** An empty, broken or non-object body must become a 400, not a thrown 500: returns the plain object or null. */
export function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export type LimitedJsonResult = { status: "ok"; value: Record<string, unknown> } | { status: "too-large" } | { status: "invalid" };

/** Read a JSON request without buffering an unbounded body: the stream is cancelled as soon as it passes maxBytes (bytes, not
 * characters), so a caller can answer «too large» apart from «not a JSON object». A missing body is invalid.
 * Any body works: a Request here, and the Roblox reply (a Response) in lib/roblox-username.ts (RLS25-60). */
export async function readLimitedJsonObject(request: { body: ReadableStream<Uint8Array> | null }, maxBytes: number): Promise<LimitedJsonResult> {
  if (!request.body || !Number.isSafeInteger(maxBytes) || maxBytes < 1) return { status: "invalid" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return { status: "too-large" }; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const value = parseJsonObject(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return value ? { status: "ok", value } : { status: "invalid" };
  } catch {
    return { status: "invalid" };
  } finally {
    reader.releaseLock();
  }
}

/** Read a small JSON request without buffering an unbounded body. */
export async function parseLimitedJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
  const result = await readLimitedJsonObject(request, maxBytes);
  return result.status === "ok" ? result.value : null;
}
