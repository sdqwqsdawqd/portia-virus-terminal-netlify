// Owner 2026-11-28: Netlify → Vercel. Since Phase 25 (T-25-12) every API answer depends on the viewer (gate, level redaction,
// editor session), so no answer may sit in a shared CDN: there is no public cached copy, no cache tag and nothing to purge.
// The Vercel CDN caches a function response only when it is given s-maxage (in Cache-Control, CDN-Cache-Control or
// Vercel-CDN-Cache-Control) and never one whose Cache-Control has private, no-cache or no-store, or that sets a cookie
// (https://vercel.com/docs/caching/cdn-cache, "Cacheable response criteria"). Vercel-CDN-Cache-Control has the top priority
// over the other two and is not sent on to the browser (https://vercel.com/docs/caching/cache-control-headers), so a later
// Cache-Control or CDN-Cache-Control added by a framework or config cannot reopen the Vercel cache for these answers.
export const noStoreHeaders = {
  "Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};
