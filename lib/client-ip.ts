import { isIP } from "node:net";

// Owner 2026-11-28: Netlify → Vercel. The one place that picks the client address for the IP buckets of the access path
// (lib/access-session.ts) and of Promotion (lib/portia-device-binding.ts): rate limits and device binding depend on it.
//
// RLS25-44: on Vercel (VERCEL=1, a system variable) only X-Vercel-Forwarded-For is read. Vercel documents it as "the public IP address
// of the client", set by the platform and kept right even when another proxy in front of Vercel rewrites X-Forwarded-For
// (https://vercel.com/docs/headers/request-headers, checked 2026-11-28). It is one address, not a list: a value with a comma,
// or anything net.isIP does not accept, is not an address and gives null (the callers' shared "unknown" bucket), so a
// malformed value can never mint a bucket of its own. X-Forwarded-For and X-Real-IP are not read there at all.
//
// Off Vercel (next dev, the local Playwright server) every one of these headers is whatever the client sent, and the old
// chain is kept for the local lanes: the Vercel header, then the first X-Forwarded-For entry, then X-Real-IP.
type Env = Readonly<Record<string, string | undefined>>;

export function clientAddressHeader(headers: Headers, env: Env = process.env): string | null {
  if (env.VERCEL === "1") {
    const value = headers.get("x-vercel-forwarded-for")?.trim() ?? "";
    return value && !value.includes(",") && isIP(value) !== 0 ? value : null;
  }
  return headers.get("x-vercel-forwarded-for")?.split(",", 1)[0]
    ?? headers.get("x-forwarded-for")?.split(",", 1)[0]
    ?? headers.get("x-real-ip")
    ?? null;
}
