import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { UPLOAD_TIMEOUT_MS, uploadRefusal } from "./image-upload.ts";
import { parseLimitedJsonObject } from "./request-json.ts";

// Owner 2026-11-27 (audit step 6): routes answer JSON with no-store when they throw, read bodies with a limit, and an upload never hangs.
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const responses = (text: string) => text.split("Response.json(").slice(1).map((part) => part.slice(0, part.indexOf(";\n")));

test("a body over the limit is refused before it is parsed; a body within it is read", async () => {
  const request = (body: string) => new Request("http://local/api", { method: "POST", body });
  assert.deepEqual(await parseLimitedJsonObject(request(JSON.stringify({ email: "a@b.c" })), 8 * 1024), { email: "a@b.c" });
  assert.equal(await parseLimitedJsonObject(request(JSON.stringify({ email: "a".repeat(9 * 1024) })), 8 * 1024), null);
  assert.equal(await parseLimitedJsonObject(new Request("http://local/api", { method: "DELETE" }), 8 * 1024), null);
});

test("/api/editors: every handler is guarded, every answer is no-store, bodies are limited", () => {
  const route = withoutComments(source("app/api/editors/route.ts"));
  for (const method of ["GET", "POST", "DELETE", "PATCH"]) {
    const start = route.indexOf(`export async function ${method}(`);
    assert.ok(start >= 0, method);
    assert.match(route.slice(start, start + 200), /\{\n {2}return guarded\("/, `${method} is wrapped`);
  }
  const guard = route.slice(route.indexOf("async function guarded("), route.indexOf("export async function GET"));
  assert.match(guard, /catch \(error\) \{[\s\S]*status: 500, headers: noStoreHeaders/);
  for (const answer of responses(route)) assert.ok(answer.includes("noStoreHeaders"), answer.slice(0, 80));
  assert.ok(!route.includes("request.text()"));
  assert.equal(route.split("parseLimitedJsonObject(request, MAX_EDITORS_BODY_BYTES)").length - 1, 2);
  assert.match(route, /const MAX_EDITORS_BODY_BYTES = 8 \* 1024;/);
});

test("/api/promotion/test: GET and POST answer a thrown error with JSON 503 no-store", () => {
  const route = withoutComments(source("app/api/promotion/test/route.ts"));
  assert.match(route, /export async function GET\(request: Request\) \{\n {2}return guarded\("read", \(\) => readTest\(request\)\);\n\}/);
  assert.match(route, /export async function POST\(request: Request\) \{\n {2}return guarded\("command", \(\) => commandTest\(request\)\);\n\}/);
  const guard = route.slice(route.indexOf("async function guarded("), route.indexOf("export async function GET"));
  assert.match(guard, /catch \(error\) \{[\s\S]*status: 503, headers: noStoreHeaders/);
});

test("/api/employees and /api/promotion/reviewer read their bodies with a limit", () => {
  const employees = withoutComments(source("app/api/employees/route.ts"));
  assert.ok(!employees.includes("request.text()"));
  assert.ok(employees.includes("parseLimitedJsonObject(request, MAX_PROFILE_PATCH_BYTES)"));
  assert.equal(employees.split("parseLimitedJsonObject(request, MAX_SMALL_BODY_BYTES)").length - 1, 2);
  assert.match(employees, /const MAX_PROFILE_PATCH_BYTES = 256 \* 1024;/);
  const reviewer = withoutComments(source("app/api/promotion/reviewer/route.ts"));
  assert.ok(!reviewer.includes("request.text()"));
  assert.ok(reviewer.includes("parsePromotionReviewerCommand(await parseLimitedJsonObject(request, 16 * 1024))"));
});

test("/api/content PUT: every answer, a refusal or an error, is no-store", () => {
  const route = withoutComments(source("app/api/content/route.ts"));
  const put = route.slice(route.indexOf("export async function PUT"));
  const answers = responses(put);
  assert.ok(answers.length >= 9);
  for (const answer of answers) assert.ok(answer.includes("noStoreHeaders"), answer.slice(0, 80));
});

test("an upload is stopped after a minute, and a second file is told the upload is running", () => {
  assert.equal(UPLOAD_TIMEOUT_MS, 60_000);
  assert.equal(uploadRefusal.busy, "Загрузка уже идёт");
  assert.match(uploadRefusal.timeout, /не ответил за минуту/);
  const editor = source("components/portia-editor.tsx");
  const upload = editor.slice(editor.indexOf("const uploadImage = async"), editor.indexOf("// Read after an awaited save"));
  assert.ok(upload.includes('if (uploadState === "uploading") { setUploadMessage(uploadRefusal.busy); return; }'));
  assert.ok(upload.includes("window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS)"));
  assert.ok(upload.includes('fetch("/api/uploads", { method: "POST", body, signal: controller.signal })'));
  assert.ok(upload.includes("controller.signal.aborted ? uploadRefusal.timeout : uploadRefusal.network"));
  assert.ok(upload.includes("window.clearTimeout(timer)"));
  // The fields show the busy note while the first upload runs, not only a refusal.
  const dossier = source("components/portia-editor-dossier.tsx");
  assert.ok(dossier.includes('const refusal = picked && uploadState !== "idle" ? uploadMessage : "";'));
  assert.ok(dossier.includes("if (uploading) { if (file && onUpload) { setPicked(true); onUpload(file); } return; }"));
});

// Security review 2026-11-27 of 48e6b99f, b57260c6, a7a2a86a (round 3): the LOW findings RLS25-32, -33, -36 and -37.
test("RLS25-32: the content tag changes with the build and with a document address, not only with the revision", async () => {
  const { contentTagFor, CONTENT_BUILD_ID } = await import("./content-response.ts");
  const secret = "s".repeat(40);
  const body = { revision: 3, updatedAt: "2026-11-27T10:00:00.000Z", viewer: { level: 2 as const, editor: false }, documents: { charter: { src: "https://a.example/doc/", external: "https://a.example/doc/" } } };
  const tag = contentTagFor(body, secret, "build-1");
  assert.equal(contentTagFor(body, secret, "build-1"), tag, "stable within one build");
  assert.notEqual(contentTagFor(body, secret, "build-2"), tag, "another deploy, another tag");
  assert.notEqual(contentTagFor({ ...body, documents: { charter: { src: "https://b.example/doc/", external: "https://a.example/doc/" } } }, secret, "build-1"), tag, "another document address");
  assert.notEqual(contentTagFor({ ...body, documents: { charter: { src: "https://a.example/doc/", external: "https://b.example/doc/" } } }, secret, "build-1"), tag, "another external address");
  assert.notEqual(contentTagFor({ ...body, documents: {} }, secret, "build-1"), tag, "no document");
  assert.match(CONTENT_BUILD_ID, /\S/);
  assert.equal(contentTagFor(body, secret), contentTagFor(body, secret, CONTENT_BUILD_ID), "the default is this server's build");
  const lib = withoutComments(source("lib/content-response.ts"));
  assert.ok(lib.includes("process.env.PORTIA_BUILD_ID || `start-${randomUUID()}`"), "a server without a build id makes one at start");
});

// Owner 2026-11-28: Netlify → Vercel. The build id comes from the Vercel system variables; the Netlify ones are ignored.
test("RLS25-32: next.config.ts inlines the Vercel deployment and commit as PORTIA_BUILD_ID, and nothing else", async () => {
  const proc = process.env as Record<string, string | undefined>;
  const keys = ["VERCEL_DEPLOYMENT_ID", "VERCEL_GIT_COMMIT_SHA", "DEPLOY_ID", "COMMIT_REF"];
  const saved = Object.fromEntries(keys.map((key) => [key, proc[key]]));
  try {
    proc.VERCEL_DEPLOYMENT_ID = "dpl_6747a1b2c3d4e5f6a7b8c9d0";
    proc.VERCEL_GIT_COMMIT_SHA = "457ddba4c0ffee457ddba4c0ffee457ddba4c0ff";
    proc.DEPLOY_ID = "netlify-deploy";
    proc.COMMIT_REF = "netlify-commit";
    const vercel = (await import(new URL("../next.config.ts?case=rls25-32-vercel", import.meta.url).href)) as { default: { env?: Record<string, string> } };
    assert.deepEqual(vercel.default.env, { PORTIA_BUILD_ID: "dpl_6747a1b2c3d4e5f6a7b8c9d0:457ddba4c0ffee457ddba4c0ffee457ddba4c0ff" });
    for (const key of keys) delete proc[key];
    const local = (await import(new URL("../next.config.ts?case=rls25-32-local", import.meta.url).href)) as { default: { env?: Record<string, string> } };
    assert.deepEqual(local.default.env, { PORTIA_BUILD_ID: "" });
  } finally {
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete proc[key]; else proc[key] = value; }
  }
});

test("RLS25-33: the commands that change an attempt read the sheet as it is now; reads keep the server copy", () => {
  const route = withoutComments(source("app/api/promotion/test/route.ts"));
  const current = route.slice(route.indexOf("async function current("), route.indexOf("async function guarded("));
  assert.ok(current.includes("loadPromotionRoster(undefined, { fresh: options.fresh === true })"));
  assert.match(route, /const stateChangingActions = new Set\(\["heartbeat", "failure", "answer"\]\);/);
  const read = route.slice(route.indexOf("async function readTest("), route.indexOf("async function commandTest("));
  assert.ok(read.includes("conservativeQualificationClientMode(request.headers));"), "a poll reads the cached copy");
  assert.ok(!read.includes("fresh"), "a poll never forces a sheet read");
  const command = route.slice(route.indexOf("async function commandTest("));
  const gate = command.indexOf("if (!stateChangingActions.has(String(body.action)))");
  const fresh = command.indexOf("const state = await current(participant, attemptId, tokenHash, mode, { fresh: true });");
  assert.ok(gate > 0 && fresh > gate, "an unknown command is refused before the sheet is read");
  for (const rpc of ["portia_promo_secure_heartbeat_test", "portia_promo_secure_fail_attempt", "portia_promo_secure_answer_question"]) {
    assert.ok(command.indexOf(rpc) > fresh, `${rpc} runs after the fresh read`);
  }
});

test("RLS25-36: PUT /api/content reads its body with the byte limit as it streams, 413 over it and 400 for a broken body", async () => {
  const { readLimitedJsonObject } = await import("./request-json.ts");
  const request = (body?: string) => new Request("http://local/api/content", { method: "PUT", body });
  assert.deepEqual(await readLimitedJsonObject(request(JSON.stringify({ revision: 1 })), 64), { status: "ok", value: { revision: 1 } });
  assert.deepEqual(await readLimitedJsonObject(request(JSON.stringify({ text: "я".repeat(40) })), 64), { status: "too-large" }, "bytes, not characters");
  assert.deepEqual(await readLimitedJsonObject(request("not json"), 64), { status: "invalid" });
  assert.deepEqual(await readLimitedJsonObject(request("[]"), 64), { status: "invalid" });
  assert.deepEqual(await readLimitedJsonObject(request(), 64), { status: "invalid" });
  const route = withoutComments(source("app/api/content/route.ts"));
  const put = route.slice(route.indexOf("export async function PUT"));
  assert.ok(!put.includes("request.text()") && !put.includes("request.json()"));
  assert.ok(put.includes("const read = await readLimitedJsonObject(request, MAX_CONTENT_BODY_BYTES);"));
  assert.ok(put.includes('if (read.status === "too-large") return Response.json({ error: "Данные слишком большие." }, { status: 413, headers: noStoreHeaders });'));
  assert.ok(put.includes('if (read.status !== "ok") return Response.json({ error: "Некорректные данные." }, { status: 400, headers: noStoreHeaders });'));
  assert.ok(put.indexOf("getEditorAccess(") < put.indexOf("readLimitedJsonObject("), "the body is read only for an editor");
});

test("RLS25-37: /api/promotion/reviewer answers a thrown error with generic JSON no-store; every /api/employees answer is no-store", () => {
  const reviewer = withoutComments(source("app/api/promotion/reviewer/route.ts"));
  assert.match(reviewer, /export async function GET\(\) \{\n {2}return guarded\("read", \(\) => readReviewer\(\)\);\n\}/);
  assert.match(reviewer, /export async function POST\(request: Request\) \{\n {2}return guarded\("command", \(\) => commandReviewer\(request\)\);\n\}/);
  const guard = reviewer.slice(reviewer.indexOf("async function guarded("), reviewer.indexOf("export async function GET"));
  assert.match(guard, /catch \(error\) \{[\s\S]*status: 503, headers: noStoreHeaders[\s\S]*status: 500, headers: noStoreHeaders/);
  assert.ok(guard.includes('error instanceof Error ? error.name : "unknown"'), "only the name of the error is logged");
  for (const answer of responses(reviewer)) assert.ok(answer.includes("noStoreHeaders"), answer.slice(0, 80));
  const employees = withoutComments(source("app/api/employees/route.ts"));
  const answers = responses(employees);
  assert.ok(answers.length >= 20);
  for (const answer of answers) assert.ok(answer.includes("noStoreHeaders"), answer.slice(0, 80));
});
