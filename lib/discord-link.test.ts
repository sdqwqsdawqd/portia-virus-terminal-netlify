// Owner 2026-12-03: «человеку нужно кидать свой Discord username/id в запросе доступа». The handle comes with the request, the site server signs a
// separate call that writes it and asks the bot to confirm it with the owner of that Discord account; the bot reports the press back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { answerAccessDiscord, claimBotJobs, parseDiscordAnswer, setAccessDiscord, signBot, type BotRpcClient } from "./bot-bridge.ts";

const secret = "s".repeat(40);
const recorder = (data: unknown) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client: BotRpcClient = { rpc: (fn, args) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { client, calls };
};
const request = "0f8b3c2e-1d4a-4b5c-9e6f-7a8b9c0d1e2f";

const token = "a".repeat(64);

test("the handle is written to THIS device's request by a signed call over «<nickname key>|<token hash>|<handle>»; without the secret nothing is sent", async () => {
  const { client, calls } = recorder({ code: "queued" });
  assert.equal(await setAccessDiscord(client, "agent_k", token, "portia_fan", secret), "queued");
  assert.equal(calls[0].fn, "portia_access_set_discord");
  const args = calls[0].args as { p_nickname_key: string; p_token_hash: string; p_discord: string; p_issued_at: number; p_signature: string };
  assert.deepEqual([args.p_nickname_key, args.p_token_hash, args.p_discord], ["agent_k", token, "portia_fan"]);
  assert.equal(args.p_signature, signBot("discord", `agent_k|${token}|portia_fan`, args.p_issued_at, secret), "the database rebuilds exactly this text");
  const off = recorder({ code: "queued" });
  assert.equal(await setAccessDiscord(off.client, "agent_k", token, "portia_fan", null), "off");
  assert.equal(off.calls.length, 0);
  const failing: BotRpcClient = { rpc: () => Promise.reject(new Error("down")) };
  assert.equal(await setAccessDiscord(failing, "agent_k", token, "portia_fan", secret), "error", "a failure never breaks the request already made");
});

test("the answer names the question and the presser, is read strictly and signed over «<job>|<id>|<username>|<true|false>»", async () => {
  const good = { jobId: request.toUpperCase(), discordId: "123456789012345678", username: "portia_fan", confirmed: true };
  assert.deepEqual(parseDiscordAnswer(good), { ...good, jobId: request }, "the job id is lowercased, as Postgres prints a uuid");
  for (const bad of [null, {}, { ...good, jobId: "x" }, { ...good, username: "Капс" }, { ...good, username: "a" }, { ...good, discordId: "12" }, { ...good, confirmed: "yes" }]) {
    assert.equal(parseDiscordAnswer(bad), null, JSON.stringify(bad));
  }
  const { client, calls } = recorder({ code: "confirmed", nickname: "Agent_K", discord: "portia_fan" });
  const answer = parseDiscordAnswer(good)!;
  assert.deepEqual(await answerAccessDiscord(client, answer, secret), { code: "confirmed", nickname: "Agent_K", discord: "portia_fan" });
  const args = calls[0].args as { p_issued_at: number; p_signature: string; p_job_id: string; p_username: string };
  assert.equal(calls[0].fn, "portia_access_discord_answer");
  assert.deepEqual([args.p_job_id, args.p_username], [request, "portia_fan"]);
  assert.equal(args.p_signature, signBot("discord-answer", `${request}|123456789012345678|portia_fan|true`, args.p_issued_at, secret));
  assert.deepEqual(await answerAccessDiscord(client, answer, null), { code: "off" });
});

test("review M1, L1, L2, L5: the migration caps the questions, targets this device's request, answers only the newest finished question, deletes a withdrawn one", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261203000000_portia_access_discord.sql", import.meta.url), "utf8");
  assert.match(sql, /where nickname_key = normalized_key and token_hash = p_token_hash and status = 'pending'/, "L1: the request of this device");
  assert.match(sql, /j\.payload ->> 'discord' = p_discord and j\.created_at > now\(\) - interval '1 hour'/, "M1: once an hour per handle");
  assert.match(sql, /r\.discord_denied_at > now\(\) - interval '1 day'/, "M1: not again after «не я» within a day");
  assert.match(sql, />= 20 then\s+return jsonb_build_object\('code', 'stored-not-asked'\)/, "M1: at most 20 questions in 10 minutes in all");
  assert.match(sql, /delete from public\.portia_bot_jobs where kind = 'link' and request_id = request\.id and status = 'queued';/, "L5: a withdrawn question is deleted, not «finished»");
  assert.match(sql, /job\.status <> 'done'/, "L2: only a question the bot finished (the message was sent)");
  assert.match(sql, /j\.created_at > job\.created_at/, "L2: only the newest question of the request");
  assert.match(sql, /p_issued_at <= request\.discord_answer_issued_at/, "L2: an older signed answer cannot undo a newer one");
  assert.match(sql, /elsif request\.discord <> p_username then/, "L3: a username must be the presser's own");
});

test("the bot takes the new kind of job, and the routes keep the order: the token first, the format before any call", async () => {
  const { client } = recorder({ code: "ok", jobs: [{ id: request, kind: "link", payload: { requestId: request } }, { id: request, kind: "чужое", payload: {} }], dmParticipants: true });
  assert.deepEqual((await claimBotJobs(client, secret))?.jobs.map((job) => job.kind), ["link"], "a kind the site does not know is dropped");
  const access = readFileSync(new URL("../app/api/access/request/route.ts", import.meta.url), "utf8");
  const discordCheck = access.indexOf("parseDiscordHandle(body?.discord)");
  assert.ok(discordCheck > 0 && discordCheck < access.indexOf("lookupRobloxUser("), "a bad Discord is refused before Roblox is asked");
  assert.ok(access.indexOf("setAccessDiscord(") > access.indexOf("submitAccessRequest("), "the handle is written only after the request exists");
  assert.match(access, /await setAccessDiscord\(createPublicSupabaseClient\(\), key, tokenHash, discord\.handle\);/, "the same token hash as the request itself");
  assert.match(access, /Discord \$\{discord\.handle\} \(не подтверждён\)/, "L4: the leaders see the handle is not confirmed yet");
  const route = readFileSync(new URL("../app/api/bot/discord/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("botTokenValid(") < route.indexOf("parseLimitedJsonObject("), "the token is checked before the body is read");
  assert.match(route, /parseLimitedJsonObject\(request, 1024\)/);
});
