import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");

test("root body tolerates attributes injected by browser extensions before hydration", () => {
  assert.match(source, /<body\s+suppressHydrationWarning>/);
});

// Contract changed 2026-11-23 (owner 2026-11-22, phase 26.2 item 3; evidence in 26.2-01-SUMMARY «Корень пункта 3»).
// Before: next/script strategy="beforeInteractive" (chosen 2026-10-29, ba5b03ce, for a dev-only React warning). In the App Router
// that strategy does not run the code at parse time: it renders `(self.__next_s=self.__next_s||[]).push([0,{children:…}])`, and
// node_modules/next/dist/client/app-bootstrap.js (loadScriptsInSequence) runs the queue only after Next's own async chunks load.
// The static access gate therefore painted in the default teal on a slow first load (Netlify). Now: a plain inline script in the
// server layout's <head>, which the browser runs itself while parsing, before <body>. React hydrates that element (it is in the
// server HTML) and never creates it on the client, the same as the inline queue script Next itself rendered in the same place.
// scripts/phase26.2-accent-boot-check.mjs checks the built page.
test("the accent boot is a plain inline script in <head> that the browser runs while parsing, not the next/script queue", () => {
  assert.doesNotMatch(source, /from "next\/script"/);
  assert.doesNotMatch(source, /beforeInteractive/);
  const head = /<head>([\s\S]*?)<\/head>/.exec(source)?.[1] ?? "";
  assert.match(head, /<script id="portia-accent-boot" dangerouslySetInnerHTML=\{\{ __html: accentBootScript \}\} suppressHydrationWarning \/>/);
  assert.doesNotMatch(head, /\b(async|defer|src|type)=/, "no attribute may delay the script or turn it into data");
  assert.ok(source.indexOf("portia-accent-boot") < source.indexOf("<body"), "the boot runs before the body");
  assert.match(source, /import \{ accentBootScript \} from "@\/lib\/accent-boot"/);
});
