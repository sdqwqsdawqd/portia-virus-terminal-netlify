/**
 * Taking a card off the page for a local file (D-55), shared by «Шаблон досье» (components/portia-template-builder.tsx) and by the PNG of a
 * combination (components/portia-combination-png.tsx, owner 2026-12-02: «комбинации именно выводить как формат PNG»).
 *
 * It does three things and nothing else: reads the style rules of the site's own sheets, takes the markup of the card a hidden frame holds,
 * and measures the real height of the finished page in a frame of the card's width. The files themselves are built in
 * lib/portia-template-export.ts, where the closed policy of D-23 / D-24 checks them.
 *
 * There is no network, no storage and no page address here: the measuring frame is sandboxed with `allow-same-origin` alone and is shown the
 * page's own text as `srcdoc`, so nothing in it can run a script or fetch anything.
 */

import { templateCardCss, templateCardVariableNames, templateCardWidth, type TemplateCssRule } from "./portia-template-export.ts";

/** The markup of the card (HTML for the page, XHTML for the PNG), the card's own CSS and the title of the file. */
export type CardCapture = Readonly<{ html: string; xhtml: string; css: string; title: string }>;

/** The style rules of the site's own style sheets (same origin only), with the @media / @container wrapper of each; the exporter keeps the card's. */
export function readSiteStyleRules(): TemplateCssRule[] {
  const rules: TemplateCssRule[] = [];
  const visit = (list: CSSRuleList, wrapper: string | undefined) => {
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) {
        rules.push({ selector: rule.selectorText, declarations: rule.style.cssText, ...(wrapper === undefined ? {} : { wrapper }) });
      } else if ("cssRules" in rule) {
        const header = /^(@[a-z-]+[^{]*)\{/i.exec(rule.cssText)?.[1].trim() ?? "";
        if (/^@(?:media|container)\s/i.test(header)) {
          if (wrapper === undefined) visit((rule as CSSGroupingRule).cssRules, header);
        } else if (/^@layer\b/i.test(header)) visit((rule as CSSGroupingRule).cssRules, wrapper);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (sheet.href !== null && new URL(sheet.href, window.location.href).origin !== window.location.origin) continue;
      visit(sheet.cssRules, undefined);
    } catch {
      // A sheet the browser will not let us read is skipped; the card's own rules live in the site's own sheets.
    }
  }
  return rules;
}

/** Takes the card the frame holds: its markup (HTML for the page, XHTML for the PNG), the card's CSS and the computed values of its variables. */
export function captureCard(frame: HTMLElement | null, title: string): CardCapture {
  const article = frame?.firstElementChild;
  if (!article) throw new Error("the card was not drawn");
  const rules = readSiteStyleRules();
  const computed = getComputedStyle(document.documentElement);
  const names = new Set([...templateCardVariableNames(rules), "--paper", "--ink", "--doc"]);
  const variables: Record<string, string> = {};
  for (const name of names) variables[name] = computed.getPropertyValue(name);
  return { html: article.outerHTML, xhtml: new XMLSerializer().serializeToString(article), css: templateCardCss(rules, variables), title };
}

/** The height the page really has at the card's width, measured in a hidden frame of the same size (the page's own media queries apply there, not the phone's). */
export async function measureCardPage(page: string): Promise<number> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.inert = true;
  frame.style.cssText = `position:fixed;top:0;left:-12000px;width:${templateCardWidth}px;height:200px;border:0;visibility:hidden;pointer-events:none`;
  const loaded = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("the page did not load")), 15_000);
    frame.onload = () => { window.clearTimeout(timer); resolve(); };
  });
  frame.srcdoc = page;
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) throw new Error("the page cannot be read");
    await Promise.all(Array.from(doc.images).map((image) => image.decode().catch(() => undefined)));
    // The card itself ends where the file ends; the document's own scroll height can be taller in some engines (an empty tail in the raster).
    const card = doc.body.firstElementChild;
    return Math.ceil(card ? card.getBoundingClientRect().bottom : doc.documentElement.scrollHeight);
  } finally {
    frame.remove();
  }
}
