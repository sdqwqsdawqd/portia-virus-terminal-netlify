import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { NICKNAME_PATTERN } from "./nickname.ts";
import {
  ROBLOX_BUCKET_LIMIT, ROBLOX_FOUND_TTL_MS, ROBLOX_GLOBAL_LIMIT, ROBLOX_MISSING_TTL_MS, ROBLOX_NOT_FOUND_TEXT, ROBLOX_REPLY_MAX_BYTES, ROBLOX_UNAVAILABLE_TEXT,
  ROBLOX_USERS_URL, ROBLOX_WINDOW_MS, createRobloxUserLookup, isRobloxUsername, parseRobloxUsersReply, robloxRefusal, robloxUsernameProblem,
} from "./roblox-username.ts";

// Owner 2026-11-29: a nickname in a request must be an existing Roblox account.

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("format: Roblox usernames are 3–20 Latin letters and digits with at most one inner underscore", () => {
  for (const ok of ["abc", "Builderman", "John_Doe", "a_b", "x1234567890123456789", "ROBLOX", "  Roblox  "]) {
    assert.equal(robloxUsernameProblem(ok), null, ok);
  }
  const cases: Array<[unknown, string]> = [
    ["", "Введите ник Roblox."], ["   ", "Введите ник Roblox."], [undefined, "Введите ник Roblox."], [42, "Введите ник Roblox."],
    ["ab", "Ник Roblox — от 3 до 20 символов."], ["a".repeat(21), "Ник Roblox — от 3 до 20 символов."],
    ["имя", "В нике Roblox только латинские буквы, цифры и «_»."], ["john doe", "В нике Roblox только латинские буквы, цифры и «_»."],
    ["john-doe", "В нике Roblox только латинские буквы, цифры и «_»."], ["a_b_c", "В нике Roblox не больше одного «_»."],
    ["a__b", "В нике Roblox не больше одного «_»."], ["_abc", "«_» не может стоять в начале или в конце ника."],
    ["abc_", "«_» не может стоять в начале или в конце ника."],
  ];
  for (const [value, message] of cases) assert.equal(robloxUsernameProblem(value), message, String(value));
  assert.equal(isRobloxUsername("John_Doe"), true);
  assert.equal(isRobloxUsername(" John"), false);
  assert.equal(isRobloxUsername(null), false);
});

test("format: every Roblox username fits the stored nickname rule pinned to SQL", () => {
  for (const name of ["abc", "John_Doe", "x1234567890123456789"]) assert.ok(NICKNAME_PATTERN.test(name), name);
});

test("reply: the canonical name and id are taken only for the same name; anything odd is not a found account", () => {
  assert.deepEqual(parseRobloxUsersReply({ data: [{ requestedUsername: "roblox", id: 1, name: "Roblox", displayName: "Roblox" }] }, "roblox"), { status: "found", id: 1, name: "Roblox" });
  assert.deepEqual(parseRobloxUsersReply({ data: [] }, "nobody"), { status: "not-found" });
  assert.deepEqual(parseRobloxUsersReply({ data: [{ id: 5, name: "OtherName" }] }, "oldname"), { status: "not-found" });
  assert.deepEqual(parseRobloxUsersReply({ data: [{ id: "1", name: "Roblox" }] }, "roblox"), { status: "not-found" });
  assert.deepEqual(parseRobloxUsersReply({ data: [{ id: 0, name: "Roblox" }] }, "roblox"), { status: "not-found" });
  assert.deepEqual(parseRobloxUsersReply({ data: [{ id: 1, name: "Ro blox" }] }, "roblox"), { status: "not-found" });
  assert.deepEqual(parseRobloxUsersReply({}, "roblox"), { status: "unavailable" });
  assert.deepEqual(parseRobloxUsersReply(null, "roblox"), { status: "unavailable" });
});

type Call = { url: string; init: RequestInit };
function fakeRoblox(reply: (name: string) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { usernames } = JSON.parse(String(init.body)) as { usernames: string[] };
    return reply(usernames[0]);
  };
  return { calls, fetch };
}
const found = (name: string, id = 77) => Response.json({ data: [{ requestedUsername: name.toLowerCase(), id, name, displayName: name }] });

test("client: one POST to the Users API with the name, banned users excluded and a timeout signal", async () => {
  const roblox = fakeRoblox(() => found("Builderman", 156));
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, warn: () => {} });
  assert.deepEqual(await lookup(" builderman ", "b1"), { status: "found", id: 156, name: "Builderman" });
  assert.equal(roblox.calls.length, 1);
  assert.equal(roblox.calls[0].url, ROBLOX_USERS_URL);
  assert.equal(ROBLOX_USERS_URL, "https://users.roblox.com/v1/usernames/users");
  assert.equal(roblox.calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(String(roblox.calls[0].init.body)), { usernames: ["builderman"], excludeBannedUsers: true });
  assert.ok(roblox.calls[0].init.signal instanceof AbortSignal);
  assert.equal(roblox.calls[0].init.redirect, "error", "RLS25-60: a redirect is never followed");
});

test("client (RLS25-60): the reply is read with a 64 KB byte cap; a larger or non-object reply is unavailable", async () => {
  assert.equal(ROBLOX_REPLY_MAX_BYTES, 64 * 1024);
  const logs: string[] = [];
  const padding = "x".repeat(ROBLOX_REPLY_MAX_BYTES);
  const huge = createRobloxUserLookup({ fetch: async () => new Response(JSON.stringify({ data: [{ id: 1, name: "BigNick" }], padding })), warn: (line) => logs.push(line) });
  assert.deepEqual(await huge("BigNick", "b1"), { status: "unavailable" });
  const list = createRobloxUserLookup({ fetch: async () => new Response("[1,2]"), warn: (line) => logs.push(line) });
  assert.deepEqual(await list("ListNick", "b1"), { status: "unavailable" });
  assert.deepEqual(logs, ["PORTIA Roblox username lookup failed: reply too large", "PORTIA Roblox username lookup failed: reply not a JSON object"]);
  const small = createRobloxUserLookup({ fetch: async () => new Response(JSON.stringify({ data: [{ id: 3, name: "SmallNick" }], padding: "x".repeat(1000) })), warn: () => {} });
  assert.deepEqual(await small("SmallNick", "b1"), { status: "found", id: 3, name: "SmallNick" });
});

test("client: a name that breaks the format is never sent to Roblox", async () => {
  const roblox = fakeRoblox(() => found("x"));
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, warn: () => {} });
  assert.deepEqual(await lookup("a__b", "b1"), { status: "not-found" });
  assert.deepEqual(await lookup("ab", "b1"), { status: "not-found" });
  assert.equal(roblox.calls.length, 0);
});

test("client: HTTP errors, broken JSON and thrown fetches are unavailable (fail-closed), logged without the nickname", async () => {
  const logs: string[] = [];
  for (const reply of [() => new Response("no", { status: 429 }), () => new Response("not json", { status: 200 }), () => { throw new TypeError("fetch failed"); }]) {
    const lookup = createRobloxUserLookup({ fetch: async () => reply(), warn: (message) => logs.push(message) });
    assert.deepEqual(await lookup("SecretNick", "b1"), { status: "unavailable" });
  }
  assert.equal(logs.length, 3);
  for (const line of logs) assert.ok(!line.includes("SecretNick"), line);
});

test("client: a slow Roblox is cut off by the timeout and answers unavailable", async () => {
  const lookup = createRobloxUserLookup({
    timeoutMs: 30,
    warn: () => {},
    fetch: (_url, init) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }),
  });
  const started = Date.now();
  // AbortSignal.timeout does not hold the event loop open; a plain timer keeps the test process alive while it fires.
  const keepAlive = setTimeout(() => {}, 2_000);
  assert.deepEqual(await lookup("SlowNick", "b1"), { status: "unavailable" });
  clearTimeout(keepAlive);
  assert.ok(Date.now() - started < 2_000);
});

test("cache: found names are kept 10 minutes, missing ones 1 minute, failures are not kept; case does not matter", async () => {
  let at = 1_000_000;
  let mode: "found" | "missing" | "down" = "found";
  const roblox = fakeRoblox(() => mode === "found" ? found("CachedNick") : mode === "missing" ? Response.json({ data: [] }) : new Response("", { status: 503 }));
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, now: () => at, warn: () => {} });
  assert.equal((await lookup("cachednick", "b1")).status, "found");
  assert.equal((await lookup("CACHEDNICK", "b2")).status, "found");
  assert.equal(roblox.calls.length, 1);
  at += ROBLOX_FOUND_TTL_MS - 1;
  assert.equal((await lookup("CachedNick", "b1")).status, "found");
  assert.equal(roblox.calls.length, 1);
  at += 2;
  mode = "missing";
  assert.equal((await lookup("CachedNick", "b1")).status, "not-found");
  assert.equal(roblox.calls.length, 2);
  at += ROBLOX_MISSING_TTL_MS - 1;
  assert.equal((await lookup("CachedNick", "b1")).status, "not-found");
  assert.equal(roblox.calls.length, 2);
  at += 2;
  mode = "down";
  assert.equal((await lookup("CachedNick", "b1")).status, "unavailable");
  assert.equal((await lookup("CachedNick", "b1")).status, "unavailable");
  assert.equal(roblox.calls.length, 4);
});

test("cache: concurrent requests for one name share one Roblox call", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const roblox = fakeRoblox(async () => { await gate; return found("SharedNick"); });
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, warn: () => {} });
  const both = Promise.all([lookup("SharedNick", "b1"), lookup("sharednick", "b2")]);
  release();
  const [first, second] = await both;
  assert.equal(first.status, "found");
  assert.deepEqual(first, second);
  assert.equal(roblox.calls.length, 1);
});

test("limits: one IP bucket and the whole instance are capped per window, cached names cost nothing", async () => {
  let at = 0;
  const roblox = fakeRoblox((name) => Response.json({ data: [{ id: 9, name }] }));
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, now: () => at, warn: () => {} });
  for (let index = 0; index < ROBLOX_BUCKET_LIMIT; index++) assert.equal((await lookup(`Nick${index}`, "same")).status, "found");
  assert.deepEqual(await lookup("NickOver", "same"), { status: "throttled" });
  assert.equal((await lookup("Nick0", "same")).status, "found", "a cached name is answered without the limit");
  assert.equal(roblox.calls.length, ROBLOX_BUCKET_LIMIT);
  at += ROBLOX_WINDOW_MS;
  assert.equal((await lookup("NickOver", "same")).status, "found", "the window resets");

  at += ROBLOX_WINDOW_MS;
  const before = roblox.calls.length;
  for (let index = 0; index < ROBLOX_GLOBAL_LIMIT; index++) assert.equal((await lookup(`Glob${index}`, `bucket${index}`)).status, "found");
  assert.deepEqual(await lookup("GlobOver", "fresh"), { status: "throttled" });
  assert.equal(roblox.calls.length - before, ROBLOX_GLOBAL_LIMIT);
});

test("limits (RLS25-58): 3 per bucket and 300 per instance; a full window map evicts the oldest window, never throttles a new bucket", async () => {
  assert.equal(ROBLOX_BUCKET_LIMIT, 3);
  assert.equal(ROBLOX_GLOBAL_LIMIT, 300);
  let at = 0;
  const roblox = fakeRoblox((name) => Response.json({ data: [{ id: 9, name }] }));
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, now: () => at, warn: () => {}, maxWindows: 3 });
  for (const bucket of ["a", "b", "c"]) { assert.equal((await lookup(`First${bucket}`, bucket)).status, "found"); at += 1; }
  assert.equal((await lookup("NewBucket", "d")).status, "found", "a new bucket is served when the map is full");
  // "a" was the oldest and was evicted; "b" kept its count (1 of 3).
  assert.equal((await lookup("Second_b", "b")).status, "found");
  assert.equal((await lookup("Third_b", "b")).status, "found");
  assert.deepEqual(await lookup("Fourth_b", "b"), { status: "throttled" });
  assert.equal(roblox.calls.length, 6);
});

test("limits (RLS25-61): a request the global limit refuses does not spend the caller's bucket", async () => {
  let at = 0;
  const roblox = fakeRoblox((name) => Response.json({ data: [{ id: 9, name }] }));
  const lookup = createRobloxUserLookup({ fetch: roblox.fetch, now: () => at, warn: () => {} });
  for (let index = 0; index < ROBLOX_GLOBAL_LIMIT; index++) assert.equal((await lookup(`Fill${index}`, `fill${index % 100}`)).status, "found");
  at = ROBLOX_WINDOW_MS / 2;
  assert.deepEqual(await lookup("VictimA", "victim"), { status: "throttled" });
  assert.deepEqual(await lookup("VictimB", "victim"), { status: "throttled" });
  at = ROBLOX_WINDOW_MS;
  // The global window has reset; the victim's own window (opened at the half minute) still runs and is untouched.
  for (let index = 0; index < ROBLOX_BUCKET_LIMIT; index++) assert.equal((await lookup(`Victim${index}x`, "victim")).status, "found");
  assert.deepEqual(await lookup("VictimOver", "victim"), { status: "throttled" });
});

test("refusal: not found 400, throttled 429, unavailable 503 with the agreed Russian text", () => {
  assert.deepEqual(robloxRefusal({ status: "not-found" }), { status: 400, body: { code: "roblox-not-found", error: ROBLOX_NOT_FOUND_TEXT } });
  assert.equal(robloxRefusal({ status: "throttled" }).status, 429);
  assert.equal(robloxRefusal({ status: "throttled" }).body.code, "throttled");
  assert.deepEqual(robloxRefusal({ status: "unavailable" }), { status: 503, body: { code: "roblox-unavailable", error: ROBLOX_UNAVAILABLE_TEXT } });
  assert.equal(ROBLOX_UNAVAILABLE_TEXT, "Не удалось проверить ник в Roblox, попробуйте позже");
});

test("routes: both request routes check the format, then Roblox, and store the canonical name", () => {
  for (const path of ["app/api/access/request/route.ts", "app/api/access/editor-request/route.ts"]) {
    const route = read(path);
    assert.ok(route.includes('from "@/lib/roblox-username"'), path);
    const format = route.indexOf("robloxUsernameProblem(body?.nickname)");
    const lookup = route.indexOf("await lookupRobloxUser(");
    const submit = route.indexOf("await submitAccessRequest(");
    assert.ok(format > 0 && lookup > format && submit > lookup, `${path}: format, then Roblox, then the database`);
    assert.ok(route.includes('if (roblox.status !== "found")'), path);
    assert.match(route, /nickname: roblox\.name,/);
    assert.doesNotMatch(route, /nickname: parsed(?:Nickname)?\.nickname/);
    assert.ok(route.includes("robloxName: roblox.name"), path);
  }
  const editor = read("app/api/access/editor-request/route.ts");
  assert.ok(editor.indexOf("await editorClient()", editor.indexOf("export async function POST")) < editor.indexOf("await lookupRobloxUser("), "the editor gate runs before Roblox");
});

test("routes (RLS25-62): every editor-request error carries a code", () => {
  const editor = read("app/api/access/editor-request/route.ts");
  assert.match(editor, /code: status === 403 \? "forbidden" : "unavailable", error: "Доступ редактора не подтверждён\."/);
  assert.equal((editor.match(/if \(!verified\.client\) return editorGateRefusal\(verified\.status\);/g) ?? []).length, 2, "GET and POST");
  for (const match of editor.matchAll(/Response\.json\(\{ ([^}]*)error:/g)) assert.match(match[1], /code: /, match[0]);
});

test("clients: both forms check the Roblox format and show the name Roblox returned; the browser never calls Roblox", () => {
  const gate = read("components/portia-access-gate.tsx");
  const screen = read("components/portia-access-gate-screen.tsx");
  const promotion = read("components/portia-promotion.tsx");
  assert.ok(gate.includes("robloxUsernameProblem(value)"));
  assert.ok(promotion.includes("robloxUsernameProblem(value)"));
  assert.ok(screen.includes("Найден в Roblox: {form.robloxName}"));
  assert.ok(promotion.includes("Найден в Roblox: {robloxName}"));
  for (const source of [gate, screen, promotion]) assert.ok(!source.includes("roblox.com"));
});
