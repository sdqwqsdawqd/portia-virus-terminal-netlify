import assert from "node:assert/strict";
import test from "node:test";
import { scriptSources, summarizeChunks } from "./bundle-size.ts";

// 26.2-01 (O22-12): the measurement of the JS weight reads the built page; these are its pure parts.

test("scriptSources lists the local script files of a page in order, once each", () => {
  const html = '<html><head><script src="/_next/static/chunks/a.js" async=""></script>'
    + '<script>(self.__next_s=self.__next_s||[]).push([0,{}])</script>'
    + '<script type="module" src="/_next/static/chunks/b.js"></script>'
    + '</head><body><script src="/_next/static/chunks/a.js" async=""></script>'
    + '<script noModule src="/_next/static/chunks/c.js"></script>'
    + '<script src="https://example.com/x.js"></script><script src=\'/_next/static/chunks/d.js\'></script></body></html>';
  assert.deepEqual(scriptSources(html), [
    "/_next/static/chunks/a.js",
    "/_next/static/chunks/b.js",
    "/_next/static/chunks/c.js",
    "/_next/static/chunks/d.js",
  ]);
});

test("scriptSources of a page without script files is empty", () => {
  assert.deepEqual(scriptSources("<html><head><script>1</script></head></html>"), []);
});

test("summarizeChunks totals the sizes and keeps the ten largest by bytes", () => {
  const files = Array.from({ length: 12 }, (_, i) => ({ path: `c${i}.js`, bytes: (i + 1) * 100, gzipBytes: (i + 1) * 10 }));
  const summary = summarizeChunks(files);
  assert.equal(summary.count, 12);
  assert.equal(summary.totalBytes, 7800);
  assert.equal(summary.totalGzip, 780);
  assert.equal(summary.top.length, 10);
  assert.deepEqual(summary.top.map((file) => file.path), ["c11.js", "c10.js", "c9.js", "c8.js", "c7.js", "c6.js", "c5.js", "c4.js", "c3.js", "c2.js"]);
});

test("summarizeChunks of nothing is zeros", () => {
  assert.deepEqual(summarizeChunks([]), { totalBytes: 0, totalGzip: 0, count: 0, top: [] });
});
