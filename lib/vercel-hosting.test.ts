import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

// Owner 2026-11-28: Netlify → Vercel (Hobby, *.vercel.app, production branch main). These checks read the repository only; the live
// deployment (headers, the client address, the toolbar, Supabase and Google sign-in on the new address) stays BLOCKED until checked
// on a Vercel preview (26.2-VERCEL-MIGRATION.md).

const root = new URL("..", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

test("hosting: no Netlify file or package; Vercel builds through npm run build, so the postbuild content scan runs (SEC-03)", () => {
  assert.ok(!existsSync(new URL("netlify.toml", root)), "netlify.toml is gone");
  const pkg = JSON.parse(read("package.json")) as { engines: { node: string }; scripts: Record<string, string>; dependencies: Record<string, string> };
  assert.ok(!Object.keys(pkg.dependencies).some((name) => name.startsWith("@netlify/")), "no @netlify package");
  // Vercel selects the Node major from engines.node (https://vercel.com/docs/functions/runtimes/node-js/node-js-versions): 22.x.
  assert.equal(pkg.engines.node, ">=22.13.0 <23");
  assert.equal(pkg.scripts.build, "next build");
  assert.equal(pkg.scripts.postbuild, "node scripts/phase25-build-scan.mjs");
  const lock = JSON.parse(read("package-lock.json")) as { packages: Record<string, { dependencies?: Record<string, string> }> };
  assert.ok(!Object.keys(lock.packages).some((path) => path.includes("@netlify/")), "the lockfile holds no @netlify package");
  assert.ok(!Object.keys(lock.packages[""].dependencies ?? {}).some((name) => name.startsWith("@netlify/")));
  const vercel = JSON.parse(read("vercel.json")) as Record<string, unknown>;
  // Owner 2026-12-08 (speed): the functions run in Mumbai (bom1), next to the database (Supabase ap-south-1); the default iad1 put ~200 ms on every call.
  assert.deepEqual(vercel, { $schema: "https://openapi.vercel.sh/vercel.json", framework: "nextjs", buildCommand: "npm run build", regions: ["bom1"] });
});

test("hosting: every API answer is no-store for the browser and the Vercel CDN; nothing is tagged or purged", async () => {
  const cdn = await import("./portia-cdn.ts");
  assert.deepEqual(Object.keys(cdn), ["noStoreHeaders"]);
  assert.deepEqual(cdn.noStoreHeaders, { "Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" });
  const routes: URL[] = [];
  const walk = (dir: URL) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const next = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(next);
      else if (entry.name === "route.ts") routes.push(next);
    }
  };
  walk(new URL("app/api/", root));
  assert.ok(routes.length >= 10);
  for (const path of routes) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /s-maxage|CDN-Cache-Control|Cache-Tag|purgeCacheTag|invalidateByTag|DeleteByTag/, path.href);
  }
});

test("hosting: no working code reads a Netlify header or build variable", () => {
  const files = ["lib/access-session.ts", "lib/portia-device-binding.ts", "lib/client-ip.ts", "lib/portia-cdn.ts", "next.config.ts", "proxy.ts",
    "lib/portia-promotion-staging-roster.ts", "lib/content-response.ts", "lib/content-limits.ts"];
  for (const file of files) {
    const code = read(file).split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    assert.doesNotMatch(code, /x-nf-|Netlify-|@netlify|process\.env\.(NETLIFY|CONTEXT|DEPLOY_ID|COMMIT_REF)\b|env\.CONTEXT\b/, file);
  }
});
