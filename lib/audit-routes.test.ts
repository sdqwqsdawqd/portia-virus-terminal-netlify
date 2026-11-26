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
