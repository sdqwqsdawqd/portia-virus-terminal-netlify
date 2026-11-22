// 26.2-01 (O22-03): the built page / must run the accent boot itself while the browser parses <head>, before <body>,
// without waiting for Next's chunks (owner 2026-11-22, item 3: the access gate on Netlify was always teal).
// Run after `npm run build`: node --experimental-strip-types scripts/phase26.2-accent-boot-check.mjs
// Reads only .next/server/app/index.html; no network, no .env*, no third-party packages. Exit 0 = pass, 1 = FAIL lines, 2 = no build.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const pagePath = join(root, ".next", "server", "app", "index.html");
if (!existsSync(pagePath)) {
  console.error("No built page at .next/server/app/index.html: run `npm run build` first (сначала npm run build).");
  process.exit(2);
}

const html = readFileSync(pagePath, "utf8");
const failures = [];
const fail = (message) => failures.push(message);

const headStart = html.search(/<head[\s>]/i);
const headEnd = html.indexOf("</head>");
const bodyStart = html.search(/<body[\s>]/i);
if (headStart < 0 || headEnd < 0 || bodyStart < 0) fail("the page has no <head>…</head> and <body>");
const head = html.slice(headStart, headEnd);

// Inline scripts the browser runs as JavaScript: no src, and no type or a JavaScript type.
const jsTypes = new Set(["", "text/javascript", "application/javascript", "module"]);
const inline = [];
for (const match of head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  const attrs = match[1];
  if (/\bsrc\s*=/i.test(attrs)) continue;
  const type = (/\btype\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? "").trim().toLowerCase();
  if (!jsTypes.has(type)) continue;
  inline.push({ attrs, code: match[2], at: headStart + match.index });
}

const isBoot = (code) => code.includes("portia-desktop-settings-v1") && code.includes("dataset.accent");
const boots = inline.filter((script) => isBoot(script.code) && !script.code.includes("__next_s"));
const queued = inline.filter((script) => script.code.includes("__next_s") && script.code.includes("portia-desktop-settings-v1"));

if (queued.length) fail("the accent boot is still a payload of Next's self.__next_s queue (runs only after Next's chunks load)");
if (boots.length !== 1) fail(`expected exactly one executable inline accent boot script in <head>, found ${boots.length}`);
const boot = boots[0];
if (boot) {
  if (/\b(async|defer|nomodule)\b/i.test(boot.attrs)) fail("the accent boot script carries async/defer/nomodule");
  if (boot.at > bodyStart) fail("the accent boot script comes after <body>");
  const gate = html.indexOf('class="access-gate"');
  if (gate > -1 && boot.at > gate) fail("the accent boot script comes after the static access gate");
}

// Run the very text of the built script in a sandbox, as lib/accent-theme.test.ts does with the source string.
function run(code, stored) {
  const dataset = {};
  const props = {};
  const documentElement = { dataset, style: { setProperty: (name, value) => { props[name] = value; } } };
  const context = vm.createContext({
    document: { documentElement },
    localStorage: { getItem: (key) => (key === "portia-desktop-settings-v1" ? stored : null) },
    sessionStorage: { getItem: () => null },
  });
  vm.runInContext(code, context, { timeout: 1000 });
  return { dataset: { ...dataset }, props: { ...props } };
}

if (boot) {
  try {
    const red = run(boot.code, JSON.stringify({ accent: "red" }));
    if (red.dataset.accent !== "red") fail(`{accent:"red"} gave data-accent=${red.dataset.accent}`);
    if (red.dataset.motion !== "full") fail(`{accent:"red"} gave data-motion=${red.dataset.motion}`);

    const custom = run(boot.code, JSON.stringify({ accent: "custom", customAccent: "#ff3366" }));
    if (custom.dataset.accent !== "custom") fail(`custom accent gave data-accent=${custom.dataset.accent}`);
    for (const token of ["--teal", "--teal-dim", "--teal-soft", "--accent-hue"]) {
      if (!custom.props[token]) fail(`custom accent did not set ${token}`);
    }

    const junk = run(boot.code, '"><script>alert(1)</script>');
    if (junk.dataset.accent !== undefined || Object.keys(junk.props).length) fail("junk settings changed the accent");
    if (junk.dataset.motion !== "full") fail(`junk settings gave data-motion=${junk.dataset.motion}`);

    const hostile = run(boot.code, JSON.stringify({ accent: "custom", customAccent: "\"><script>alert(1)</script>" }));
    if (hostile.dataset.accent !== undefined || Object.keys(hostile.props).length) fail("a tampered custom colour reached the page");
  } catch (error) {
    fail(`the accent boot script threw in the sandbox: ${error.message}`);
  }
}

if (failures.length) {
  for (const message of failures) console.log(`FAIL ${message}`);
  process.exit(1);
}
console.log(`PASS the accent boot runs in <head> while parsing (offset ${boot.at} < <body> ${bodyStart}); red, custom, junk and tampered cases behave`);
