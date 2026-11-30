import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import { accessSessionSecret } from "./access-session.ts";
import { resolveGate, type GateDependencies } from "./access-gate.ts";
import { getEditorAccess } from "./editor-access.ts";
import { autoRevokeAccess, markSheetSeen, MIN_ROSTER_FOR_REVOKE } from "./bot-bridge.ts";
import { nicknameKey } from "./nickname.ts";
import { loadUsersRoster } from "./users-roster.ts";

// The one place where the dependencies of the site gate are put together (closes IN-04 of Phase 24). /api/content and
// /api/access/status must reach the same decision for the same request: the viewer key of a copy, the fetched-copy check and
// the status poll all rest on it, so neither route builds its own callback. The route creates the session client, because the
// same client also serves the editor's read of the content row (lib/server-read.ts). No import of the Next.js cookie helpers
// here, so node:test can import this module.

// A transient network error while asking who the session is must not read as "not an editor": the gate fails closed instead.
export function editorAccessFor(client: SupabaseClient): GateDependencies["editorAccess"] {
  return async () => {
    const { data, error } = await client.auth.getUser();
    if (isAuthRetryableFetchError(error)) return { canEdit: false, unavailable: true as const };
    const access = await getEditorAccess(client, data.user);
    return { canEdit: access.canEdit, unavailable: access.unavailable };
  };
}

// Throws when the session secret is not configured: the route answers 503 (fail closed).
export function gateDependencies(client: SupabaseClient): GateDependencies {
  return { client, sessionSecret: accessSessionSecret(), editorAccess: editorAccessFor(client), sheetPresence: (nickname) => sheetPresence(nickname, client), autoRevoke: (nickname) => autoRevoke(client, nickname) };
}

// Owner 2026-11-30: «пропали из таблицы — доступ убирается». The sheet of «Пользователи» (lib/users-roster.ts, cached 20 s); a sheet that did not
// load, or holds fewer than MIN_ROSTER_FOR_REVOKE people, says "unknown".
// Review 2026-11-30 (L4): a sheet that did not load is not asked again for 20 s (no 8-second wait on every gate call while Google is down).
let sheetDownUntil = 0;
// Review 2026-11-30 (M2): a person seen in the sheet ends the watch in the database, at most once in 10 minutes per server.
const seenAt = new Map<string, number>();

export async function sheetPresence(nickname: string, client?: SupabaseClient): Promise<"present" | "missing" | "unknown"> {
  const key = nicknameKey(nickname);
  if (key === null || Date.now() < sheetDownUntil) return "unknown";
  const roster = await loadUsersRoster();
  if (roster.status !== "ok") { sheetDownUntil = Date.now() + 20_000; return "unknown"; }
  if (roster.keys.size < MIN_ROSTER_FOR_REVOKE) return "unknown";
  if (!roster.keys.has(key)) return "missing";
  if (client && Date.now() - (seenAt.get(key) ?? 0) > 10 * 60_000) {
    if (seenAt.size > 500) seenAt.clear();
    seenAt.set(key, Date.now());
    await markSheetSeen(client, key);
  }
  return "present";
}

async function autoRevoke(client: SupabaseClient, nickname: string): Promise<boolean> {
  const key = nicknameKey(nickname);
  if (key === null) return false;
  const code = await autoRevokeAccess(client, key);
  if (code !== "revoked" && code !== "watching") console.warn("PORTIA auto-revoke", code);
  return code === "revoked";
}

export async function resolveGateFor(request: Request, client: SupabaseClient) {
  return resolveGate(request.headers, gateDependencies(client));
}
