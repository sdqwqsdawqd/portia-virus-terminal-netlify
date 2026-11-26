import assert from "node:assert/strict";
import test from "node:test";
import {
  accessRosterFromRows,
  findPromotionAccessEntry,
  loadPromotionAccessRoster,
  findPromotionRosterEntry,
  loadPromotionRoster,
  promotionRosterFromRows,
} from "./portia-promotion-sheet.ts";
import { promotionTitles } from "./portia-promotion.ts";

const header = ["НИК", "Звание", "След. звание", "Анти-Спидран", "Дата"];

test("promotion access reads only Portia B2:B35 and rejects duplicate normalized nicknames", async () => {
  let requested = "";
  const result = await loadPromotionAccessRoster((async (input: URL | RequestInfo) => {
    requested = String(input);
    return new Response("Alice\n\nBOB");
  }) as typeof fetch);
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.match(requested, /range=B2:B35/);
  assert.equal(findPromotionAccessEntry(result.roster, " alice ")?.nickname, "Alice");
  assert.deepEqual(result.roster.map((entry) => entry.nicknameKey), ["alice", "bob"]);
  assert.throws(() => accessRosterFromRows([["Alice"], [" alice "]]));
  assert.throws(() => accessRosterFromRows([["Ａlice"], ["Alice"]]), /duplicate/i);
});

test("promotion sheet parses quoted CSV and preserves display spelling", async () => {
  let request: { url: string; init?: RequestInit } | undefined;
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    request = { url: String(input), init };
    return new Response(`${header.join(",")}\n"Portia,User",Академик,Стажёр,"Можно повысить ✅",01.10.2026`);
  }) as typeof fetch;
  const result = await loadPromotionRoster(fetcher);
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.roster[0]?.nickname, "Portia,User");
  assert.equal(result.roster[0]?.nicknameKey, "portia,user");
  assert.equal(result.roster[0]?.availableFrom, "2026-09-30T21:00:00.000Z");
  assert.match(request?.url ?? "", /range=A61:E85/);
  assert.equal(request?.init?.cache, "no-store");
  assert.ok(request?.init?.signal instanceof AbortSignal);
});

test("the live A61:E85 range may start directly with its first participant", async () => {
  const result = await loadPromotionRoster((async () => new Response(
    'sadfg3214,Ассистент,Научный сотрудник,"Можно повысить ✅",17.09.2026\n,,,,',
  )) as typeof fetch);
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.deepEqual(result.roster.map((entry) => entry.nickname), ["sadfg3214"]);
});

test("promotion sheet treats changed headers and invalid dates as unavailable", async () => {
  for (const csv of [
    `Ник,Звание,След. звание,Анти-Спидран,Дата\nUser,Академик,Стажёр,Ожидание,01.10.2026`,
    `${header.join(",")}\nUser,Академик,Стажёр,Ожидание,31.02.2026`,
  ]) {
    const result = await loadPromotionRoster((async () => new Response(csv)) as typeof fetch);
    assert.deepEqual(result, { status: "invalid-source", reason: "invalid-data" });
  }
});

test("partial promotion rows and Unicode-equivalent identities invalidate the source", async () => {
  for (const csv of [
    `${header.join(",")}\n,Академик,Стажёр,Ожидание,01.10.2026`,
    `${header.join(",")}\nUser,Академик,,Ожидание,01.10.2026`,
    `${header.join(",")}\nＡlice,Академик,Стажёр,Ожидание,01.10.2026\nAlice,Академик,Стажёр,Ожидание,01.10.2026`,
  ]) {
    assert.deepEqual(await loadPromotionRoster((async () => new Response(csv)) as typeof fetch), { status: "invalid-source", reason: "invalid-data" });
  }
});

test("promotion sheet returns unavailable for network and HTTP failures", async () => {
  assert.deepEqual(
    await loadPromotionRoster((async () => { throw new Error("offline"); }) as typeof fetch),
    { status: "unavailable", reason: "network" },
  );
  assert.deepEqual(
    await loadPromotionRoster((async () => new Response("bad", { status: 503 })) as typeof fetch),
    { status: "unavailable", reason: "http" },
  );
});

test("promotion sheet ignores blank nickname rows and lookup is case-insensitive", () => {
  const roster = promotionRosterFromRows([
    header,
    ["", "", "", "", ""],
    ["", "N/A", "N/A", "", ""],
    ["Display_Name", "Лаборант", "Исследователь", "Можно повысить ✅", "2026-10-01"],
  ]);
  assert.equal(roster.length, 1);
  assert.equal(findPromotionRosterEntry(roster, " display_NAME ")?.nickname, "Display_Name");
  assert.equal(findPromotionRosterEntry(roster, "missing"), undefined);
});

test("promotion sheet accepts only the exact empty-slot placeholder", () => {
  for (const row of [
    ["", "N/A", "Стажёр", "", ""],
    ["", "N/A", "N/A", "Ожидание", ""],
    ["", "N/A", "N/A", "", "01.10.2026"],
  ]) {
    assert.throws(() => promotionRosterFromRows([header, row]), /partial row/i);
  }
});

test("promotion sheet accepts every canonical title spelling and its exact successor", () => {
  const rows = promotionTitles.map((title, index) => [
    `User_${index + 1}`,
    title.label,
    promotionTitles[index + 1]?.label ?? "",
    "Можно повысить ✅",
    "01.10.2026",
  ]);
  const roster = promotionRosterFromRows([header, ...rows]);
  assert.deepEqual(roster.map(({ titleId }) => titleId), promotionTitles.map(({ id }) => id));
});

test("promotion sheet rejects unknown titles, wrong successors, duplicate nicknames and oversized fields", () => {
  const invalidRows = [
    [["User", "Неизвестно", "Стажёр", "Ожидание", "01.10.2026"]],
    [["User", "Академик", "Лаборант", "Ожидание", "01.10.2026"]],
    [
      ["User", "Академик", "Стажёр", "Ожидание", "01.10.2026"],
      ["user", "Академик", "Стажёр", "Ожидание", "01.10.2026"],
    ],
    [["x".repeat(65), "Академик", "Стажёр", "Ожидание", "01.10.2026"]],
  ];
  for (const rows of invalidRows) assert.throws(() => promotionRosterFromRows([header, ...rows]));
});

// Audit 2026-11-27 (step 1): one server copy per range for 30 s, shared by every viewer; failures are never kept; a fresh read refreshes it.
test("the sheet copy is shared for its TTL, never keeps a failure and is refreshed by a fresh read", async () => {
  const { createPromotionSheetCache, PROMOTION_SHEET_TTL_MS } = await import("./portia-promotion-sheet.ts");
  assert.ok(PROMOTION_SHEET_TTL_MS >= 30_000 && PROMOTION_SHEET_TTL_MS <= 60_000);
  let at = 1_000_000;
  const cache = createPromotionSheetCache({ ttlMs: PROMOTION_SHEET_TTL_MS, now: () => at });
  const requested: string[] = [];
  let fail = false;
  const fetcher = (async (input: URL | RequestInfo) => {
    requested.push(String(input));
    if (fail) throw new Error("offline");
    return String(input).includes("B2:B35") ? new Response("Alice") : new Response(`${header.join(",")}\nAlice,Академик,Стажёр,Ожидание,01.10.2026`);
  }) as typeof fetch;
  const options = { cache };
  // Five polls of two ranges within the TTL: one request per range.
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await loadPromotionAccessRoster(fetcher, options)).status, "ok");
    assert.equal((await loadPromotionRoster(fetcher, options)).status, "ok");
    at += 5_000;
  }
  assert.equal(requested.length, 2);
  // Overlapping loads share one request.
  at += PROMOTION_SHEET_TTL_MS;
  await Promise.all([loadPromotionRoster(fetcher, options), loadPromotionRoster(fetcher, options)]);
  assert.equal(requested.length, 3);
  // A fresh read (a reviewer's command, a submit) always asks the sheet, and its copy serves the next poll.
  await loadPromotionRoster(fetcher, { cache, fresh: true });
  assert.equal(requested.length, 4);
  await loadPromotionRoster(fetcher, options);
  assert.equal(requested.length, 4);
  // A failure is answered as it was before the cache and is not kept.
  at += PROMOTION_SHEET_TTL_MS;
  fail = true;
  assert.deepEqual(await loadPromotionRoster(fetcher, options), { status: "unavailable", reason: "network" });
  fail = false;
  assert.equal((await loadPromotionRoster(fetcher, options)).status, "ok");
  assert.equal(requested.length, 6);
  // reset() drops every range.
  cache.reset();
  await loadPromotionAccessRoster(fetcher, options);
  assert.equal(requested.length, 7);
});

test("a caller with its own fetch and no cache option is never cached; the routes use fresh reads for commands", async () => {
  let calls = 0;
  const fetcher = (async () => { calls += 1; return new Response("Alice"); }) as typeof fetch;
  await loadPromotionAccessRoster(fetcher);
  await loadPromotionAccessRoster(fetcher);
  assert.equal(calls, 2);
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("app/api/promotion/reviewer/route.ts"), /export async function POST[\s\S]*loadPromotionRoster\(undefined, \{ fresh: true \}\)/);
  assert.match(read("app/api/promotion/test/route.ts"), /body\.action === "start"\) \{[\s\S]{0,200}loadPromotionRoster\(undefined, \{ fresh: true \}\)/);
  const api = read("lib/portia-promotion-api.ts");
  const submit = api.slice(api.indexOf("export async function submitPromotionRequest"));
  assert.match(submit, /deps\.loadAccessRoster\(\{ fresh: true \}\)/);
  assert.match(submit, /deps\.loadRoster\(\{ fresh: true \}\)/);
  assert.match(read("components/portia-promotion.tsx"), /const statusPollMs = 30_000;/);
});
