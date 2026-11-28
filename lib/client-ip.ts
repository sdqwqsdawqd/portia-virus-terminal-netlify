// Owner 2026-11-28: Netlify → Vercel. The one place that picks the client address for the IP buckets of the access path
// (lib/access-session.ts) and of Promotion (lib/portia-device-binding.ts): rate limits and device binding depend on it.
//
// On Vercel the client cannot choose these values: Vercel overwrites X-Forwarded-For with the address of the client and does not
// forward external IPs "to prevent IP spoofing"; X-Vercel-Forwarded-For and X-Real-IP carry the same address, and
// X-Vercel-Forwarded-For stays right even when another proxy in front of Vercel rewrites X-Forwarded-For
// (https://vercel.com/docs/headers/request-headers, checked 2026-11-28). `ipAddress()` of @vercel/functions reads X-Real-IP;
// the package is not needed for one header. The platform header comes first, as x-nf-client-connection-ip did on Netlify.
//
// Off Vercel (next dev, the local Playwright server) every one of these headers is whatever the client sent, exactly as before;
// with none of them the callers fall back to their old "unknown" bucket.
export function clientAddressHeader(headers: Headers): string | null {
  return headers.get("x-vercel-forwarded-for")?.split(",", 1)[0]
    ?? headers.get("x-forwarded-for")?.split(",", 1)[0]
    ?? headers.get("x-real-ip")
    ?? null;
}
