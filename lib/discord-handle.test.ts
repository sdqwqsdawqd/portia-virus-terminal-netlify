import assert from "node:assert/strict";
import test from "node:test";
import { DISCORD_HANDLE_HINT, DISCORD_OLD_TAG_HINT, isDiscordId, parseDiscordHandle } from "./discord-handle.ts";

test("owner 2026-12-03: a Discord username or id is accepted as Discord writes it; anything else gets one plain hint", () => {
  assert.deepEqual(parseDiscordHandle(" @Portia_Fan.01 "), { ok: true, handle: "portia_fan.01" }, "«@», spaces and capitals are dropped");
  assert.deepEqual(parseDiscordHandle("123456789012345678"), { ok: true, handle: "123456789012345678" });
  assert.equal(isDiscordId("123456789012345678"), true);
  assert.equal(isDiscordId("portia_fan"), false);
  for (const bad of ["", "a", "x".repeat(33), "two..dots", "с кириллицей", "name with space", 42, null]) {
    assert.deepEqual(parseDiscordHandle(bad), { ok: false, error: DISCORD_HANDLE_HINT }, String(bad));
  }
  assert.deepEqual(parseDiscordHandle("OldName#1234"), { ok: false, error: DISCORD_OLD_TAG_HINT }, "the old tags are explained, not just refused");
});
