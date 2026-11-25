import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { desktopCovered } from "./desktop-covered.ts";
import { componentFamily, lf } from "./component-source.ts";

// Owner 2026-11-22 item 12 (26.2-03): a phone faster without losing the look — the desktop hidden by a window stops animating,
// the heavy blurs and long shadows of a phone become a near-opaque fill and a short shadow.

const win = (over: Partial<{ open: boolean; minimized: boolean; maximized: boolean; exiting: "close" | "minimize" }> = {}) => ({ open: true, minimized: false, maximized: false, ...over });
const closed = { open: false, minimized: false, maximized: false };

test("desktopCovered: a phone is covered by any window in view, a PC only by a maximized one", () => {
  assert.equal(desktopCovered({ windows: {}, phone: true }), false, "no windows");
  assert.equal(desktopCovered({ windows: { archive: closed, info: closed }, phone: true }), false, "only closed windows");
  assert.equal(desktopCovered({ windows: { archive: win(), info: closed }, phone: true }), true, "a phone with one open window");
  assert.equal(desktopCovered({ windows: { archive: win({ minimized: true }) }, phone: true }), false, "a phone with only a minimized window");
  assert.equal(desktopCovered({ windows: { archive: win() }, phone: false }), false, "a PC with an ordinary window");
  assert.equal(desktopCovered({ windows: { archive: win(), info: win({ maximized: true }) }, phone: false }), true, "a PC with a maximized window");
  assert.equal(desktopCovered({ windows: { archive: win({ maximized: true, minimized: true }) }, phone: false }), false, "a PC with a maximized but minimized window");
  assert.equal(desktopCovered({ windows: { archive: win({ exiting: "close" }) }, phone: true }), false, "a closing window no longer counts on a phone");
  assert.equal(desktopCovered({ windows: { archive: win({ maximized: true, exiting: "close" }) }, phone: false }), false, "nor on a PC");
  assert.equal(desktopCovered({ windows: { archive: win({ exiting: "minimize" }) }, phone: true }), false, "a minimizing window is leaving too");
});

const css = lf(readFileSync(new URL("../app/portia.css", import.meta.url), "utf8"));
const usersTab = css.indexOf("users-tab:start");

test("26.2-03 item 12: the wallpaper and the assistant pause under html[data-desktop-covered] and resume from the same frame", () => {
  const pause = 'html[data-desktop-covered="true"] :is(.desktop-wallpaper-frame, .desktop-assistant), html[data-desktop-covered="true"] :is(.desktop-wallpaper-frame, .desktop-assistant) * { animation-play-state: paused !important; }';
  const at = css.indexOf(`\n${pause}\n`);
  assert.ok(at > 0, "one rule pauses both and everything inside them");
  assert.ok(at < usersTab, "the rule stands before the users-tab block");
  // a pause, not an animation switched off (D-10: the system motion setting is never read).
  assert.doesNotMatch(css, /data-desktop-covered[^{]*\{[^}]*animation(?:-name)?:\s*none/);
  assert.doesNotMatch(css, /prefers-reduced-motion[^{]*\{[^}]*data-desktop-covered/);
});

test("26.2-03 item 12: on a phone the blurs become a near-opaque fill of the same colour and the window shadows are short", () => {
  const block = css.match(/\n@media \(max-width: 900px\) \{\n {2}\.system-bar \{ backdrop-filter: none;[\s\S]*?\n\}\n/)?.[0] ?? "";
  assert.ok(block, "one phone block");
  assert.ok(css.indexOf(block) < usersTab, "the block stands before the users-tab block");
  assert.ok(block.includes("\n  .system-bar { backdrop-filter: none; background: oklch(.171 calc(.016 * var(--accent-chroma)) var(--accent-hue) / .98); }"), "the system bar: the same shade, no blur");
  assert.ok(block.includes("\n  .taskbar { backdrop-filter: none; background: oklch(.168 calc(.014 * var(--accent-chroma)) var(--accent-hue) / .98); }"), "the taskbar: the same shade, no blur");
  assert.ok(block.includes("\n  .qualification-focus-backdrop { backdrop-filter: none; background: rgba(1,5,5,.94); }"), "the qualification backdrop: darker, no blur or grey");
  assert.ok(block.includes("\n  .app-window { box-shadow: 0 8px 24px rgba(0,0,0,.48), 0 0 0 1px rgba(255,255,255,.02); }"), "a short shadow, the same transparency");
  assert.ok(block.includes("\n  .app-window.is-active { box-shadow: 0 8px 24px rgba(0,0,0,.58), 0 0 0 1px rgba(var(--desktop-glow), .08); }"), "the active window keeps its accent ring");
  // the PC rules are untouched.
  assert.match(css, /\n\.system-bar \{[^}]*backdrop-filter: blur\(16px\);/);
  assert.match(css, /\n\.taskbar \{[^}]*backdrop-filter: blur\(14px\);/);
  assert.match(css, /\n\.app-window\.is-active \{[^}]*box-shadow: 0 28px 90px rgba\(0,0,0,\.58\)/);
  // nothing after the block brings a blur back on a phone.
  const after = css.slice(css.indexOf(block) + block.length);
  assert.doesNotMatch(after, /\.(?:system-bar|taskbar|qualification-focus-backdrop) \{[^}]*backdrop-filter: blur/);
});

const spider = lf(readFileSync(new URL("../components/portia-wallpaper-spider.tsx", import.meta.url), "utf8"));
const desktopMain = componentFamily("portia-desktop")[0].text;
const taskbar = lf(readFileSync(new URL("../components/portia-desktop-taskbar.tsx", import.meta.url), "utf8"));

test("26.2-03 item 12: the spider stops its frames while the desktop is covered, as on a hidden tab, and goes on when it is uncovered", () => {
  assert.ok(spider.includes('attributeFilter: ["data-motion", "data-spider", "data-desktop-covered"]'), "the attribute wakes sync()");
  assert.ok(spider.includes('const covered = () => root.dataset.desktopCovered === "true";'));
  const sync = spider.slice(spider.indexOf("const sync = () => {"), spider.indexOf("const watcher = new MutationObserver(sync);"));
  assert.ok(sync.includes("if (!document.hidden && !covered()) {\n        if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }"), "uncovered: the loop resumes with a fresh clock, so nothing jumps");
  assert.ok(sync.indexOf("cancelAnimationFrame(frame);\n      frame = 0;\n    };") > 0, "covered or hidden: the loop stops");
});

test("26.2-03 item 12: the desktop sets html[data-desktop-covered] from its windows and removes it when uncovered or unmounted", () => {
  assert.ok(desktopMain.includes('import { desktopCovered } from "@/lib/desktop-covered";'));
  assert.ok(desktopMain.includes("const covered = desktopCovered({ windows, phone: infoPhone });"));
  const effect = desktopMain.slice(desktopMain.indexOf("const covered = desktopCovered("), desktopMain.indexOf("}, [covered]);"));
  assert.ok(effect.includes("if (!covered) return;"));
  assert.ok(effect.includes('root.dataset.desktopCovered = "true";'));
  assert.ok(effect.includes("return () => { delete root.dataset.desktopCovered; };"), "the cleanup runs when uncovered and on unmount");
});

test("26.2-03 item 12: the clock and the window preview do not work on a hidden tab; the data timers stay", () => {
  assert.ok(desktopMain.includes("const clockTimer = window.setInterval(() => { if (!document.hidden) tick(); }, 1000);"), "the clock skips its seconds on a hidden tab");
  // owner 2026-11-25: the clock ticks in its own TaskbarClock (no whole-desktop render each second); it catches up there on return.
  assert.ok(desktopMain.includes('const onVisible = () => { if (document.visibilityState === "visible") tick(); };'), "and catches up at once on return");
  assert.ok(desktopMain.includes("<TaskbarClock onDay={setToday} />") && !desktopMain.includes("setClock(" + "new Intl"), "the seconds never re-render the whole desktop");
  assert.ok(desktopMain.includes('const onVisible = () => { if (document.visibilityState === "visible") { void fetchContent();'), "the data still catches up on return");
  const paint = taskbar.slice(taskbar.indexOf("const paint = () => {"), taskbar.indexOf("paint();\n"));
  assert.ok(paint.startsWith("const paint = () => {\n      if (document.hidden) return;"), "the preview copies no window on a hidden tab");
  assert.ok(desktopMain.includes("const employeeSyncTimer = window.setInterval(fetchEmployees, 5 * 60 * 1000);"), "the data timer is not touched");
});
