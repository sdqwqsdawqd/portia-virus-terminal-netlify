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

// RLS25-59 (owner 2026-11-29, review of bc734292, M2): the two access request routes refuse on Vercel when the platform header is
// missing or not one valid address, instead of putting every such caller into one shared "unknown" bucket (a bucket anyone could
// fill for everybody else, and that the Roblox lookup would count as a single caller). Production runs on Vercel, where the
// header is always set, so this answers only a broken platform path. Off Vercel (next dev, the local lanes) nothing changes.
export const CLIENT_ADDRESS_MISSING_TEXT = "Не удалось определить адрес подключения. Обновите страницу и попробуйте позже.";

export function platformAddressMissing(headers: Headers, env: Env = process.env): boolean {
  return env.VERCEL === "1" && clientAddressHeader(headers, env) === null;
}

/** The 503 body of an access request route when platformAddressMissing is true. */
export function clientAddressRefusal() {
  return { code: "no-client-address", error: CLIENT_ADDRESS_MISSING_TEXT } as const;
}
