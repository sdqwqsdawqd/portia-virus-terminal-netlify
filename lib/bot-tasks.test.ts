// Owner 2026-12-07 (bot, step 2): «/задания» and «вам выданы задания» go to the Discord account CONFIRMED with the access request, never to a name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { claimBotJobs, readBotTasks, signBot, type BotRpcClient } from "./bot-bridge.ts";

const secret = "s".repeat(40);
const recorder = (data: unknown) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client: BotRpcClient = { rpc: (fn, args) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { client, calls };
};
const id = "123456789012345678";

test("the tasks are read by a signed call over the account id; a malformed id or no secret sends nothing", async () => {
  const { client, calls } = recorder({ code: "ok", nickname: "agent_k", status: "assigned", targetTitleId: "researcher", tasks: ["Сдать отчёт", 7, "Пройти обход"] });
  assert.deepEqual(await readBotTasks(client, id, secret), { code: "ok", nickname: "agent_k", status: "assigned", targetTitleId: "researcher", tasks: ["Сдать отчёт", "Пройти обход"] });
  const args = calls[0].args as { p_discord_id: string; p_issued_at: number; p_signature: string };
  assert.equal(calls[0].fn, "portia_bot_tasks");
  assert.equal(args.p_signature, signBot("tasks", id, args.p_issued_at, secret));
  for (const bad of ["agent_k", "12", `${id}0000`]) {
    const probe = recorder({ code: "ok" });
    assert.deepEqual(await readBotTasks(probe.client, bad, secret), { code: "invalid" });
    assert.equal(probe.calls.length, 0);
  }
  const off = recorder({ code: "ok" });
  assert.deepEqual(await readBotTasks(off.client, id, null), { code: "off" });
  assert.equal(off.calls.length, 0);
  assert.deepEqual(await readBotTasks(recorder({ code: "not-linked" }).client, id, secret), { code: "not-linked" });
  assert.deepEqual(await readBotTasks({ rpc: () => Promise.reject(new Error("down")) }, id, secret), { code: "error" });
});

test("the bot takes the 'tasks' job; an unknown kind is still dropped", async () => {
  const jobs = [{ id: "a", kind: "tasks", payload: { discordId: id } }, { id: "b", kind: "erase", payload: {} }];
  const claimed = await claimBotJobs(recorder({ code: "ok", jobs, dmParticipants: true }).client, secret);
  assert.deepEqual(claimed?.jobs.map((job) => job.kind), ["tasks"]);
});

test("the migration queues by a trigger only for a confirmed account, keeps the reviewed functions and reads only the asker's own tasks", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261207000000_portia_bot_tasks.sql", import.meta.url), "utf8");
  assert.match(sql, /kind in \('promote', 'notice', 'dm', 'link', 'tasks'\)/u);
  assert.match(sql, /discord_confirmed_at is not null/u);
  assert.match(sql, /if confirmed is null then return new; end if;/u, "no confirmed Discord — no message");
  assert.match(sql, /portia_bot_signed\('tasks', p_discord_id/u);
  assert.match(sql, /if not found then return jsonb_build_object\('code', 'not-linked'\); end if;/u);
  assert.match(sql, /is distinct from p_discord_id then return jsonb_build_object\('code', 'not-linked'\)/u, "a nickname now confirmed by another account is not read");
  assert.match(sql, /case when r\.discord_confirmed_at is not null then r\.discord_id end[\s\S]*r\.discord is not null/u, "review M1: the newest request naming a Discord decides");
  assert.equal(sql.match(/p\.status = 'active'/gu)?.length, 2, "review L3, L4: an inactive person gets nothing");
  assert.doesNotMatch(sql, /create or replace function public\.portia_promo_/u, "the reviewed promotion functions stay as they are");
  assert.doesNotMatch(sql, /grant execute on function public\.portia_bot_(confirmed_discord|tasks_queue)/u, "the helpers are not callable from outside");
  const route = readFileSync(new URL("../app/api/bot/tasks/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("botTokenValid") < route.indexOf("readBotTasks("), "the token first");
});
