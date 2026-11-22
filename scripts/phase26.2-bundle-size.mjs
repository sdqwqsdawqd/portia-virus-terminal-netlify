// 26.2-01 (O22-12): the JS weight of the build, read from .next after `next build`.
// Run: node --experimental-strip-types scripts/phase26.2-bundle-size.mjs
// Reads only .next/server/app/index.html and .next/static/chunks/**/*.js; no network, no .env*.
// Prints JSON: { head, initial: {bytes,gzip,files}, all: {bytes,gzip,count}, top }.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { scriptSources, summarizeChunks } from "../lib/bundle-size.ts";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const pagePath = join(root, ".next", "server", "app", "index.html");
const chunksDir = join(root, ".next", "static", "chunks");

if (!existsSync(pagePath) || !existsSync(chunksDir)) {
  console.error("No built page at .next/server/app/index.html: run `npm run build` first (сначала npm run build).");
  process.exit(2);
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith(".js")) out.push(full);
  }
  return out;
}

function sizeOf(full) {
  const body = readFileSync(full);
  return { path: relative(join(root, ".next"), full).split("\\").join("/"), bytes: body.length, gzipBytes: gzipSync(body).length };
}

let head = "unknown";
try { head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim(); } catch {}

const html = readFileSync(pagePath, "utf8");
const initialFiles = [];
for (const src of scriptSources(html)) {
  const full = join(root, ".next", src.replace(/^\/_next\//, "").split("?")[0]);
  if (existsSync(full)) initialFiles.push(sizeOf(full));
}
const initial = summarizeChunks(initialFiles);
const all = summarizeChunks(walk(chunksDir).map(sizeOf));

console.log(JSON.stringify({
  head,
  initial: { bytes: initial.totalBytes, gzip: initial.totalGzip, files: initial.count, list: initialFiles.map((file) => file.path) },
  all: { bytes: all.totalBytes, gzip: all.totalGzip, count: all.count },
  top: all.top,
}, null, 2));
