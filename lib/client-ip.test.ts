import test from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import { CLIENT_ADDRESS_MISSING_TEXT, clientAddressHeader, clientAddressRefusal, platformAddressMissing } from "./client-ip.ts";

// RLS25-44 (owner 2026-11-28, security review of the Vercel move): on Vercel only the platform header counts, as one
// validated address; off Vercel the old chain stays for next dev and the local Playwright lanes.
const vercel = { VERCEL: "1" } as const;
const local = {} as const;

test("on Vercel the address is x-vercel-forwarded-for alone, trimmed and validated", () => {
  assert.equal(clientAddressHeader(new Headers({ "x-vercel-forwarded-for": "203.0.113.9" }), vercel), "203.0.113.9");
  assert.equal(clientAddressHeader(new Headers({ "x-vercel-forwarded-for": "  2001:db8::5 " }), vercel), "2001:db8::5");
  assert.equal(clientAddressHeader(new Headers({ "x-vercel-forwarded-for": "::ffff:203.0.113.9" }), vercel), "::ffff:203.0.113.9");
});

test("on Vercel x-forwarded-for and x-real-ip are never read", () => {
  const spoof = new Headers({ "x-forwarded-for": "198.51.100.7", "x-real-ip": "192.0.2.1" });
  assert.equal(clientAddressHeader(spoof, vercel), null);
  spoof.set("x-vercel-forwarded-for", "203.0.113.9");
  assert.equal(clientAddressHeader(spoof, vercel), "203.0.113.9");
});

test("on Vercel a list, garbage or an empty value is not an address", () => {
  for (const value of ["203.0.113.9, 198.51.100.7", "203.0.113.9,", "not-an-ip", "", "   ", "256.1.1.1", "01.2.3.4", "1.2.3",
    "[2001:db8::5]", "2001:db8::1::2", "garbage:with:colons", "x".repeat(300)]) {
    assert.equal(clientAddressHeader(new Headers({ "x-vercel-forwarded-for": value }), vercel), null, JSON.stringify(value));
  }
  assert.equal(clientAddressHeader(new Headers(), vercel), null);
});

test("only VERCEL=1 switches to the platform mode", () => {
  const headers = new Headers({ "x-forwarded-for": "198.51.100.7" });
  for (const env of [local, { VERCEL: "0" }, { VERCEL: "true" }, { VERCEL: "" }]) {
    assert.equal(clientAddressHeader(headers, env), "198.51.100.7", JSON.stringify(env));
  }
});

test("off Vercel the old chain is unchanged: the Vercel header, the first x-forwarded-for entry, x-real-ip", () => {
  assert.equal(clientAddressHeader(new Headers({ "x-vercel-forwarded-for": "203.0.113.9, 1.1.1.1", "x-forwarded-for": "2.2.2.2" }), local), "203.0.113.9");
  assert.equal(clientAddressHeader(new Headers({ "x-forwarded-for": "198.51.100.7, 10.0.0.1", "x-real-ip": "192.0.2.1" }), local), "198.51.100.7");
  assert.equal(clientAddressHeader(new Headers({ "x-real-ip": "192.0.2.1" }), local), "192.0.2.1");
  assert.equal(clientAddressHeader(new Headers({ "x-nf-client-connection-ip": "192.0.2.1" }), local), null);
  assert.equal(clientAddressHeader(new Headers(), local), null);
});

test("the default env is process.env", () => {
  const saved = process.env.VERCEL;
  try {
    process.env.VERCEL = "1";
    assert.equal(clientAddressHeader(new Headers({ "x-forwarded-for": "198.51.100.7" })), null);
    delete process.env.VERCEL;
    assert.equal(clientAddressHeader(new Headers({ "x-forwarded-for": "198.51.100.7" })), "198.51.100.7");
  } finally {
    if (saved === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = saved;
  }
});

test("RLS25-59: on Vercel a missing or invalid platform address is refused; off Vercel nothing is refused", () => {
  const broken = [
    new Headers(),
    new Headers({ "x-vercel-forwarded-for": "203.0.113.9, 198.51.100.7" }),
    new Headers({ "x-vercel-forwarded-for": "garbage", "x-forwarded-for": "198.51.100.7" }),
  ];
  for (const headers of broken) {
    assert.equal(platformAddressMissing(headers, vercel), true);
    assert.equal(platformAddressMissing(headers, local), false);
  }
  assert.equal(platformAddressMissing(new Headers({ "x-vercel-forwarded-for": "203.0.113.9" }), vercel), false);
  assert.deepEqual(clientAddressRefusal(), { code: "no-client-address", error: CLIENT_ADDRESS_MISSING_TEXT });
  assert.equal(CLIENT_ADDRESS_MISSING_TEXT, "Не удалось определить адрес подключения. Обновите страницу и попробуйте позже.");
});

test("RLS25-59: both access request routes answer 503 before the IP bucket and the Roblox lookup", () => {
  for (const path of ["app/api/access/request/route.ts", "app/api/access/editor-request/route.ts"]) {
    const route = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const guard = route.indexOf("if (platformAddressMissing(request.headers)) return Response.json(clientAddressRefusal(), { status: 503");
    assert.ok(guard > 0, path);
    assert.ok(guard < route.indexOf("accessIpBucket(request.headers") && guard < route.indexOf("await lookupRobloxUser("), path);
  }
});
