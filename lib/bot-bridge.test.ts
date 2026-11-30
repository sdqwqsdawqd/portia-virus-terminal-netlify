import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { accessTokenDigest } from "./access-session.ts";
import { resolveGate } from "./access-gate.ts";
import type { AccessRpcClient } from "./access-store.ts";
import { autoRevokeAccess, botSigningSecret, botTokenValid, claimBotJobs, finishBotJob, parseBotFinish, sendBotNotice, signBot, type BotRpcClient } from "./bot-bridge.ts";
import { botStatusOf } from "./bot-status.ts";

const secret = "k".repeat(40);
const token = "t".repeat(40);
const bearer = (value: string) => new Headers({ authorization: `Bearer ${value}` });

test("owner 2026-11-30: only the exact bot token opens /api/bot/*; an unset or short token refuses everyone", () => {
  assert.equal(botTokenValid(bearer(token), { PORTIA_BOT_TOKEN: token }), true);
  assert.equal(botTokenValid(bearer(token + "x"), { PORTIA_BOT_TOKEN: token }), false);
  assert.equal(botTokenValid(new Headers(), { PORTIA_BOT_TOKEN: token }), false);
  assert.equal(botTokenValid(new Headers({ authorization: token }), { PORTIA_BOT_TOKEN: token }), false, "the Bearer scheme only");
  assert.equal(botTokenValid(bearer("short"), { PORTIA_BOT_TOKEN: "short" }), false, "a short configured token is no token");
  assert.equal(botTokenValid(bearer(token), {}), false);
  assert.equal(botSigningSecret({ PORTIA_BOT_SIGNING_SECRET: "short" }), null);
  assert.equal(botSigningSecret({ PORTIA_BOT_SIGNING_SECRET: secret }), secret);
});

test("the signature is the text public.portia_bot_signed rebuilds: 'bot-v1|action|body|issued_at'", () => {
  assert.equal(signBot("claim", "", 1700000000, secret), createHmac("sha256", secret).update("bot-v1|claim||1700000000").digest("hex"));
  const sql = readFileSync(new URL("../supabase/migrations/20261130000000_portia_bot_bridge.sql", import.meta.url), "utf8");
  assert.match(sql, /'bot-v1\|' \|\| p_action \|\| '\|' \|\| p_body \|\| '\|' \|\| p_issued_at::text/u);
  assert.match(sql, /portia_bot_signed\('notice', p_topic \|\| '\|' \|\| p_nickname \|\| '\|' \|\| p_detail,/u);
  assert.match(sql, /portia_bot_signed\('finish', p_job_id::text \|\| '\|' \|\| p_ok::text \|\| '\|' \|\| p_result,/u);
  assert.match(sql, /portia_bot_signed\('auto-revoke', normalized_key,/u);
});

function recorder(answer: unknown): BotRpcClient & { calls: { fn: string; args: Record<string, unknown> }[] } {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rpc(fn, args) { calls.push({ fn, args }); return Promise.resolve({ data: answer, error: null }); } };
}

test("notices, claims, answers and the revocation are signed calls; nothing is called without the secret", async () => {
  const notice = recorder({ code: "queued" });
  assert.equal(await sendBotNotice(notice, "access-request", "  Agent_K ", "из таблицы", secret), "queued");
  const args = notice.calls[0].args;
  assert.equal(args.p_nickname, "Agent_K");
  assert.equal(args.p_signature, signBot("notice", "access-request|Agent_K|из таблицы", args.p_issued_at as number, secret));
  const silent = recorder({ code: "queued" });
  assert.equal(await sendBotNotice(silent, "access-request", "Agent_K", "", null), "off");
  assert.equal(silent.calls.length, 0);
  const failing: BotRpcClient = { rpc: () => Promise.reject(new Error("down")) };
  assert.equal(await sendBotNotice(failing, "promotion-request", "Agent_K", "", secret), "error", "a notice never throws into the visitor's request");

  const claim = recorder({ code: "ok", jobs: [{ id: "11111111-1111-4111-8111-111111111111", kind: "promote", payload: { nickname: "Agent_K" } }, { id: 5, kind: "x", payload: {} }], dmParticipants: false });
  assert.deepEqual(await claimBotJobs(claim, secret), { jobs: [{ id: "11111111-1111-4111-8111-111111111111", kind: "promote", payload: { nickname: "Agent_K" } }], dmParticipants: false });
  assert.equal(await claimBotJobs(recorder({ code: "unauthorized" }), secret), null);

  const finish = parseBotFinish({ id: "11111111-1111-4111-8111-111111111111", ok: true, result: { summary: "Повышен", before: "Лаборант", bad: { x: 1 }, "not a key": 1 } })!;
  assert.deepEqual(finish.result, { summary: "Повышен", before: "Лаборант" }, "a flat object of short values with plain keys");
  const done = recorder({ code: "updated" });
  assert.equal(await finishBotJob(done, finish, secret), "updated");
  const text = done.calls[0].args.p_result as string;
  assert.equal(done.calls[0].args.p_signature, signBot("finish", `${finish.id}|true|${text}`, done.calls[0].args.p_issued_at as number, secret));
  assert.equal(parseBotFinish({ id: "nope", ok: true, result: {} }), null);

  const revoke = recorder({ code: "revoked" });
  assert.equal(await autoRevokeAccess(revoke, "agent_k", secret), "revoked");
  assert.equal(revoke.calls[0].args.p_signature, signBot("auto-revoke", "agent_k", revoke.calls[0].args.p_issued_at as number, secret));
});

const sessionSecret = "s".repeat(40);
const accessToken = "a".repeat(43);
const headers = new Headers({ cookie: `portia_access=${accessToken}` });
const gateClient = (state: Record<string, unknown>): AccessRpcClient => ({ rpc(fn, args) {
  if (fn === "portia_access_closure_enabled") return Promise.resolve({ data: true, error: null });
  assert.equal(args?.p_token_hash, accessTokenDigest(accessToken, sessionSecret));
  return Promise.resolve({ data: state, error: null });
} });

test("owner 2026-11-30: a person admitted «из таблицы» who vanished from the sheet is refused once the database revoked them; anything uncertain keeps them in", async () => {
  const asked: string[] = [];
  let answer = true;
  const base = { sessionSecret, editorAccess: async () => ({ canEdit: false }), autoRevoke: async (nickname: string) => { asked.push(nickname); return answer; } };
  const sheet = { state: "approved", nickname: "Agent_K", level: 2, origin: "sheet" };
  const gone = await resolveGate(headers, { ...base, client: gateClient(sheet), sheetPresence: async () => "missing" });
  assert.equal(gone.mode === "closed" && gone.allowed, false);
  assert.deepEqual(gone.state, { state: "revoked", nickname: "Agent_K", retryAt: null });
  assert.deepEqual(asked, ["Agent_K"]);
  // Review 2026-11-30 (M2): the database watches 30 minutes first; while it watches, the person keeps the site.
  answer = false;
  const watched = await resolveGate(headers, { ...base, client: gateClient(sheet), sheetPresence: async () => "missing" });
  assert.equal(watched.mode === "closed" && watched.allowed, true, "watching, not revoked yet");
  answer = true;
  for (const presence of ["present", "unknown"] as const) {
    const kept = await resolveGate(headers, { ...base, client: gateClient(sheet), sheetPresence: async () => presence });
    assert.equal(kept.mode === "closed" && kept.allowed, true, presence);
  }
  const outside = await resolveGate(headers, { ...base, client: gateClient({ ...sheet, origin: "outside" }), sheetPresence: async () => "missing" });
  assert.equal(outside.mode === "closed" && outside.allowed, true, "a person admitted from outside the sheet is never checked against it");
  assert.equal(asked.length, 2);
  const sql = readFileSync(new URL("../supabase/migrations/20261130000000_portia_bot_bridge.sql", import.meta.url), "utf8");
  assert.match(sql, /first_missing_at from public\.portia_access_sheet_missing where nickname_key = normalized_key\) > now\(\) - interval '30 minutes'/u);
});

test("review 2026-11-30: a promotion is never handed to the bot twice; the token is not the signing secret; a result fits the database", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261130000000_portia_bot_bridge.sql", import.meta.url), "utf8");
  assert.match(sql, /returning j\.id, j\.kind, j\.payload, j\.created_at/u, "claim returns only the rows it claimed");
  assert.match(sql, /and kind <> 'promote';/u, "an unanswered promotion is not queued again");
  assert.match(sql, /return jsonb_build_object\('code', 'already-done'\)/u);
  assert.match(sql, /request\.reviewer_id is distinct from auth\.uid\(\) and not public\.portia_is_owner\(\)/u);
  assert.equal(botTokenValid(bearer(token), { PORTIA_BOT_TOKEN: token, PORTIA_BOT_SIGNING_SECRET: token }), false);
  const long = parseBotFinish({ id: "11111111-1111-4111-8111-111111111111", ok: false, result: { a: "я".repeat(500), b: "я".repeat(500), c: "я".repeat(500), d: "😀".repeat(500) } })!;
  const total = Object.values(long.result).reduce<number>((sum, value) => sum + Array.from(String(value)).length, 0);
  assert.ok(total <= 1200, `${total}`);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/u.test(JSON.stringify(long.result)) && !JSON.stringify(long.result).includes("\\ud"), "no lone surrogate");
});

test("/статус: the title, the next one and the line of the window's rule; no record — not found", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  assert.deepEqual(botStatusOf("Ghost", undefined, now), { found: false, nickname: "Ghost" });
  const status = botStatusOf("agent_k", { nickname: "Agent_K", nicknameKey: "agent_k", title: "Лаборант", titleId: "laboratory-assistant", nextTitle: "Исследователь", nextTitleId: "researcher", antiSpeedrun: "", availableFrom: "2026-11-01T00:00:00.000Z" } as never, now);
  assert.equal(status.found && status.title, "Лаборант");
  assert.equal(status.found && status.nextTitle, "Исследователь");
  assert.equal(status.found && status.line, "Можно подать заявку на повышение.");
});
