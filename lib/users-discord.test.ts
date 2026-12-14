import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseUsersDiscord, parseUsersList, UsersReplyError } from "./users-model.ts";
import { buildUsersView, discordView } from "./users-view.ts";
import { usersCopy } from "./users-copy.ts";

// Owner 2026-12-14: the «Пользователи» tab shows the Discord of a request and whether that account answered «Это я» to the bot.

const pendingRow = {
  id: "11111111-1111-4111-8111-111111111111",
  nickname: "Probe_One",
  nicknameKey: "probe_one",
  origin: "outside",
  createdAt: "2026-12-14T10:00:00.000Z",
  existingLevel: null,
  canDecide: true,
  reason: null,
};
const personRow = {
  id: "22222222-2222-4222-8222-222222222222",
  nickname: "Probe_Two",
  nicknameKey: "probe_two",
  origin: "sheet",
  level: 2,
  approvedAt: "2026-12-10T10:00:00.000Z",
  canSetLevel: true,
  canRevoke: true,
  reason: null,
  lastEvent: null,
};
const list = (pending: unknown[], people: unknown[]) => ({
  callerIsOwner: false,
  pendingTotalAll: pending.length,
  serverNow: "2026-12-14T10:00:00.000Z",
  pending: { total: pending.length, rows: pending },
  people: { total: people.length, rows: people },
  closed: { total: 0, rows: [] },
});

test("discord: absent and null mean none; the three states parse; the id comes only with «confirmed» (and only to the owner)", () => {
  assert.deepEqual(parseUsersDiscord({ handle: "portia_fan", id: null, state: "confirmed" }), { handle: "portia_fan", id: null, state: "confirmed" });
  assert.equal(parseUsersDiscord(undefined), null);
  assert.equal(parseUsersDiscord(null), null);
  assert.deepEqual(parseUsersDiscord({ handle: "portia_fan", id: null, state: "waiting" }), { handle: "portia_fan", id: null, state: "waiting" });
  assert.deepEqual(parseUsersDiscord({ handle: "portia_fan", id: null, state: "denied" }), { handle: "portia_fan", id: null, state: "denied" });
  assert.deepEqual(
    parseUsersDiscord({ handle: "portia_fan", id: "123456789012345678", state: "confirmed" }),
    { handle: "portia_fan", id: "123456789012345678", state: "confirmed" },
  );
});

test("discord: a malformed value is an unexpected reply, never shown", () => {
  for (const bad of [
    "portia_fan",
    { handle: "Portia Fan", id: null, state: "waiting" },
    { handle: "a..b", id: null, state: "waiting" },
    { handle: "portia_fan", id: null, state: "maybe" },
    { handle: "portia_fan", id: "123", state: "confirmed" },
    { handle: "portia_fan", id: "123456789012345678", state: "waiting" },
  ]) assert.throws(() => parseUsersDiscord(bad), UsersReplyError, JSON.stringify(bad));
});

test("discord: a list before the migration parses without the key; after it the rows carry the Discord", () => {
  const before = parseUsersList(list([pendingRow], [personRow]));
  assert.equal("discord" in before.pending.rows[0], false);
  assert.equal("discord" in before.people.rows[0], false);

  const after = parseUsersList(list(
    [{ ...pendingRow, discord: { handle: "portia_fan", id: null, state: "waiting" } }],
    [{ ...personRow, discord: { handle: "123456789012345678", id: "123456789012345678", state: "confirmed" } }],
  ));
  assert.equal(after.pending.rows[0].discord?.state, "waiting");
  assert.equal(after.people.rows[0].discord?.state, "confirmed");
  assert.throws(() => parseUsersList(list([{ ...pendingRow, discord: { handle: "x", id: null, state: "waiting" } }], [])), UsersReplyError);
});

test("discord view: a name gets «@», an id gets «ID», the state is a plaque; closed rows show no Discord line", () => {
  assert.equal(discordView(null), null);
  const waiting = discordView({ handle: "portia_fan", id: null, state: "waiting" });
  assert.equal(waiting?.text, "@portia_fan");
  assert.deepEqual(waiting?.plaque, { text: usersCopy.discordWaiting, tone: "neutral" });
  const denied = discordView({ handle: "portia_fan", id: null, state: "denied" });
  assert.deepEqual(denied?.plaque, { text: usersCopy.discordDenied, tone: "warning" });
  assert.equal(denied?.hint, usersCopy.discordDeniedHint);
  const confirmedName = discordView({ handle: "portia_fan", id: "123456789012345678", state: "confirmed" });
  assert.deepEqual(confirmedName?.plaque, { text: usersCopy.discordConfirmed, tone: "accent" });
  assert.equal(confirmedName?.hint, "ID 123456789012345678");
  const confirmedId = discordView({ handle: "123456789012345678", id: "123456789012345678", state: "confirmed" });
  assert.equal(confirmedId?.text, "ID 123456789012345678");
  assert.equal(confirmedId?.hint, null);

  const view = buildUsersView(parseUsersList({
    ...list([{ ...pendingRow, discord: { handle: "portia_fan", id: null, state: "waiting" } }], [personRow]),
    closed: { total: 1, rows: [{ nickname: "Probe_Three", nicknameKey: "probe_three", status: "rejected", decidedAt: "2026-12-13T10:00:00.000Z", retryAt: null, lastEvent: null }] },
  }), "", new Date("2026-12-14T10:00:00.000Z"));
  assert.equal(view.pending.rows[0].discord?.text, "@portia_fan");
  assert.equal(view.people.rows[0].discord, null, "a person without a Discord shows «не указан»");
  assert.equal(view.closed.rows[0].discord, undefined, "closed rows have no Discord line");
});

test("discord SQL: the list carries the Discord of a pending request and of a person's newest approved request; the helper is internal", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261214000000_portia_users_discord.sql", import.meta.url), "utf8");
  assert.match(sql, /'discord', rows\.discord_info\n    \) order by rows\.created_at asc/u);
  assert.match(sql, /'discord', rows\.discord_info\n    \) order by rows\.level desc/u);
  assert.match(sql, /r\.status = 'approved' and r\.discord is not null\n        order by r\.decided_at desc nulls last, r\.created_at desc limit 1/u);
  assert.match(sql, /'id', case when p_confirmed and p_discord_id is not null then p_discord_id else null end/u);
  assert.equal(sql.match(/portia_access_discord_info\(r\.discord, case when caller_is_owner then r\.discord_id end,/gu)?.length, 2, "the id reaches only the owner");
  assert.match(sql, /revoke all on function public\.portia_access_discord_info\(text, text, boolean, boolean\) from public, anon, authenticated;/u);
  assert.doesNotMatch(sql, /grant execute on function public\.portia_access_discord_info[^;]*\b(anon|authenticated)\b/u);
  assert.match(sql, /if not public\.portia_can_edit_tab\('users'\) then raise exception 'forbidden'; end if;/u);
});
