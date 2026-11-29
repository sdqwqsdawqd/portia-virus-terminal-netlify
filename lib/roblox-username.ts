// A nickname in a request must be a real Roblox account (owner 2026-11-29, 26.2). Two steps:
// 1. the Roblox format (client and server): 3–20 characters, Latin letters and digits, at most one underscore, never first or last;
// 2. the server asks Roblox whether the account exists and takes its canonical name and id (never from the browser).
// Roblox API: POST https://users.roblox.com/v1/usernames/users {"usernames":[...],"excludeBannedUsers":true}
// (Users API v1, https://create.roblox.com/docs/cloud/legacy/users/v1, swagger https://users.roblox.com/docs/json/v1);
// the reply is {"data":[{"requestedUsername","id","name","displayName",...}]}, an unknown or banned name is simply absent.
// The format is a subset of the stored rule NICKNAME_PATTERN (lib/nickname.ts, pinned to SQL), so no database change is needed.
// The access request has no column for the Roblox id: the id is returned to the route but not stored (that would need SQL).
// Fail-closed: when Roblox cannot answer, the request is refused with a "try later" message, never accepted unchecked.

import { isValidNickname, nicknameKey } from "./nickname.ts";
import { readLimitedJsonObject } from "./request-json.ts";

export const ROBLOX_USERNAME_PATTERN = /^(?=.{3,20}$)[A-Za-z0-9]+(?:_[A-Za-z0-9]+)?$/;
export const ROBLOX_USERS_URL = "https://users.roblox.com/v1/usernames/users";
export const ROBLOX_LOOKUP_TIMEOUT_MS = 3_000;
export const ROBLOX_FOUND_TTL_MS = 10 * 60_000;
// A missing name is kept shorter: someone who has just created the account, or fixed a typo on Roblox, is not held back for long.
export const ROBLOX_MISSING_TTL_MS = 60_000;
export const ROBLOX_CACHE_MAX = 1_000;
// RLS25-60: the reply for one name is a few hundred bytes; it is read with a byte cap and a larger one is "unavailable".
export const ROBLOX_REPLY_MAX_BYTES = 64 * 1024;
// Roblox itself allows about 500 calls a minute from one address (x-ratelimit-limit). The site asks Roblox at most once per
// uncached name per request, at most ROBLOX_BUCKET_LIMIT times per IP bucket and ROBLOX_GLOBAL_LIMIT times overall per window,
// so the request routes never multiply traffic to Roblox. The counters live in the memory of one server instance.
// RLS25-58 (owner 2026-11-29, review of bc734292): 3 per bucket and 300 per instance. With the old 6/60 a few address groups
// sending random names could spend the whole instance budget and lock every honest caller out for the minute; now that takes
// 100 groups, and the platform rate-limit rule in front of the routes (26.2-VERCEL-MIGRATION.md) cuts such a burst earlier.
// The database throttle (D-06: 10 per IP bucket a day, 20 new a minute) cannot be asked first: it is counted only inside the
// signed write RPC portia_access_submit_request, which inserts the request and needs the canonical Roblox name; a read-only
// check would need a new RPC (SQL), so the order stays format → Roblox → signed write.
export const ROBLOX_WINDOW_MS = 60_000;
export const ROBLOX_BUCKET_LIMIT = 3;
export const ROBLOX_GLOBAL_LIMIT = 300;

export const ROBLOX_UNAVAILABLE_TEXT = "Не удалось проверить ник в Roblox, попробуйте позже";
export const ROBLOX_NOT_FOUND_TEXT = "Такого ника нет в Roblox. Проверьте написание.";
export const ROBLOX_THROTTLED_TEXT = "Слишком много проверок ника. Попробуйте через минуту.";

/** The Russian reason a nickname breaks the Roblox format, or null when it fits. The value is trimmed first, as the routes do. */
export function robloxUsernameProblem(raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return "Введите ник Roblox.";
  if (value.length < 3 || value.length > 20) return "Ник Roblox — от 3 до 20 символов.";
  if (!/^[A-Za-z0-9_]+$/.test(value)) return "В нике Roblox только латинские буквы, цифры и «_».";
  if ((value.match(/_/g) ?? []).length > 1) return "В нике Roblox не больше одного «_».";
  if (value.startsWith("_") || value.endsWith("_")) return "«_» не может стоять в начале или в конце ника.";
  return ROBLOX_USERNAME_PATTERN.test(value) ? null : "Проверьте ник Roblox.";
}

export function isRobloxUsername(value: unknown): value is string {
  return typeof value === "string" && ROBLOX_USERNAME_PATTERN.test(value);
}

export type RobloxLookup =
  | { status: "found"; id: number; name: string }
  | { status: "not-found" }
  | { status: "unavailable" }
  | { status: "throttled" };

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export type RobloxLookupOptions = {
  fetch?: Fetch;
  now?: () => number;
  timeoutMs?: number;
  warn?: (message: string) => void;
  /** How many IP-bucket windows are kept (default ROBLOX_CACHE_MAX); a test sets a small number. */
  maxWindows?: number;
};

/** Reads the Roblox reply for one requested name. Anything unexpected is "unavailable", never "found". */
export function parseRobloxUsersReply(payload: unknown, requested: string): RobloxLookup {
  if (typeof payload !== "object" || payload === null || !Array.isArray((payload as { data?: unknown }).data)) return { status: "unavailable" };
  const key = nicknameKey(requested);
  for (const item of (payload as { data: unknown[] }).data) {
    if (typeof item !== "object" || item === null) continue;
    const { id, name } = item as { id?: unknown; name?: unknown };
    // The canonical name must be the same name (only the letter case may differ) and fit the stored rule.
    if (typeof id === "number" && Number.isSafeInteger(id) && id > 0 && isValidNickname(name) && nicknameKey(name) === key) {
      return { status: "found", id, name };
    }
  }
  return { status: "not-found" };
}

type Entry = { result: Extract<RobloxLookup, { status: "found" | "not-found" }>; expiresAt: number };

export function createRobloxUserLookup(options: RobloxLookupOptions = {}) {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? ROBLOX_LOOKUP_TIMEOUT_MS;
  const warn = options.warn ?? ((message: string) => console.error(message));
  const maxWindows = options.maxWindows ?? ROBLOX_CACHE_MAX;
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<RobloxLookup>>();
  const windows = new Map<string, { start: number; count: number }>();
  const global = { start: Number.NEGATIVE_INFINITY, count: 0 };

  // RLS25-61: a limit is only checked here (an expired window is reset); the count goes up in lookup once both limits pass.
  function hasRoom(window: { start: number; count: number }, limit: number, at: number) {
    if (at - window.start >= ROBLOX_WINDOW_MS) { window.start = at; window.count = 0; }
    return window.count < limit;
  }

  function bucketWindow(bucket: string, at: number) {
    let window = windows.get(bucket);
    if (!window) {
      // Expired windows are dropped first; the global window is kept apart, so filling the map never resets it.
      if (windows.size >= maxWindows) for (const [old, value] of windows) if (at - value.start >= ROBLOX_WINDOW_MS) windows.delete(old);
      // RLS25-58: a full map evicts the oldest window instead of throttling every new bucket. The oldest is the one closest to
      // its reset anyway; the global limit still caps the instance.
      if (windows.size >= maxWindows) {
        let oldest: string | undefined;
        let oldestStart = Number.POSITIVE_INFINITY;
        for (const [key, value] of windows) if (value.start < oldestStart) { oldest = key; oldestStart = value.start; }
        if (oldest !== undefined) windows.delete(oldest);
      }
      window = { start: at, count: 0 };
      windows.set(bucket, window);
    }
    return window;
  }

  async function ask(name: string): Promise<RobloxLookup> {
    try {
      const response = await doFetch(ROBLOX_USERS_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ usernames: [name], excludeBannedUsers: true }),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
        // RLS25-60: a redirect is never followed (it would send the name elsewhere); it fails like any other error.
        redirect: "error",
      });
      if (!response.ok) {
        warn(`PORTIA Roblox username lookup failed: HTTP ${response.status}`);
        await response.body?.cancel().catch(() => {});
        return { status: "unavailable" };
      }
      const reply = await readLimitedJsonObject(response, ROBLOX_REPLY_MAX_BYTES);
      if (reply.status !== "ok") {
        warn(`PORTIA Roblox username lookup failed: ${reply.status === "too-large" ? "reply too large" : "reply not a JSON object"}`);
        return { status: "unavailable" };
      }
      return parseRobloxUsersReply(reply.value, name);
    } catch (error) {
      // Only the kind of failure is logged, never the nickname.
      warn(`PORTIA Roblox username lookup failed: ${error instanceof Error ? error.name : "unknown"}`);
      return { status: "unavailable" };
    }
  }

  /**
   * Checks one nickname against Roblox. `bucket` is the caller's rate key (the access IP bucket). A cached answer costs no
   * call and no limit; concurrent requests for one name share one call. A name that breaks the format is never sent.
   */
  return async function lookup(raw: string, bucket: string): Promise<RobloxLookup> {
    const name = raw.trim();
    if (!isRobloxUsername(name)) return { status: "not-found" };
    const key = name.toLowerCase();
    const at = now();
    const cached = cache.get(key);
    if (cached && cached.expiresAt > at) return cached.result;
    if (cached) cache.delete(key);
    const pending = inflight.get(key);
    if (pending) return pending;
    const own = bucketWindow(bucket, at);
    // RLS25-61: both limits are checked first, then both are counted: an address over its limit does not spend the global
    // budget, and a request the global limit refuses does not spend the caller's bucket.
    if (!hasRoom(own, ROBLOX_BUCKET_LIMIT, at) || !hasRoom(global, ROBLOX_GLOBAL_LIMIT, at)) return { status: "throttled" };
    own.count += 1;
    global.count += 1;
    const promise = ask(name).then((result) => {
      if (result.status === "found" || result.status === "not-found") {
        if (cache.size >= ROBLOX_CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(key, { result, expiresAt: now() + (result.status === "found" ? ROBLOX_FOUND_TTL_MS : ROBLOX_MISSING_TTL_MS) });
      }
      return result;
    }).finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  };
}

/** The process-wide lookup the request routes share (one cache and one set of limits per server instance). */
export const lookupRobloxUser = createRobloxUserLookup();

/** The reply of a request route when the nickname is not a found Roblox account. */
export function robloxRefusal(result: Exclude<RobloxLookup, { status: "found" }>): { status: number; body: { code: string; error: string } } {
  if (result.status === "not-found") return { status: 400, body: { code: "roblox-not-found", error: ROBLOX_NOT_FOUND_TEXT } };
  if (result.status === "throttled") return { status: 429, body: { code: "throttled", error: ROBLOX_THROTTLED_TEXT } };
  return { status: 503, body: { code: "roblox-unavailable", error: ROBLOX_UNAVAILABLE_TEXT } };
}
