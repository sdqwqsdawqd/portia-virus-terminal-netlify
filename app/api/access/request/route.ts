import { ACCESS_ORIGINS, type AccessOrigin } from "@/lib/access-levels";
import { accessIpBucket, accessSessionSecret, accessSubmitSecret, accessTokenDigest, buildAccessCookie, createAccessToken, readAccessToken } from "@/lib/access-session";
import { accessSubmitStatus, reportAccessSubmit } from "@/lib/access-request-reply";
import { submitAccessRequest } from "@/lib/access-store";
import { sendBotNotice } from "@/lib/bot-bridge";
import { clientAddressRefusal, platformAddressMissing } from "@/lib/client-ip";
import { parseNicknameInput } from "@/lib/nickname";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { lookupRobloxUser, robloxRefusal, robloxUsernameProblem } from "@/lib/roblox-username";
import { createPublicSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await parseLimitedJsonObject(request, 1024);
    const parsedNickname = parseNicknameInput(body?.nickname);
    const origin = body?.origin;
    // Owner 2026-11-29: the nickname must be a real Roblox account. The Roblox format first, then Roblox itself (after the body
    // limit and the format; its own per-IP-bucket and global limits, a cache per name), fail-closed; the canonical name is stored.
    const formatProblem = robloxUsernameProblem(body?.nickname);
    if (!parsedNickname || formatProblem || typeof origin !== "string" || !(ACCESS_ORIGINS as readonly string[]).includes(origin)) {
      return Response.json({ code: "invalid", error: formatProblem ?? "Укажите ник Roblox и кем вы являетесь." }, { status: 400, headers: noStoreHeaders });
    }
    // RLS25-59: on Vercel no valid platform address → 503, never the shared "unknown" bucket.
    if (platformAddressMissing(request.headers)) return Response.json(clientAddressRefusal(), { status: 503, headers: noStoreHeaders });
    const secret = accessSessionSecret();
    const ipBucket = accessIpBucket(request.headers, secret);
    const roblox = await lookupRobloxUser(parsedNickname.nickname, ipBucket);
    if (roblox.status !== "found") {
      const refusal = robloxRefusal(roblox);
      return Response.json(refusal.body, { status: refusal.status, headers: noStoreHeaders });
    }
    const existingToken = readAccessToken(request.headers);
    const token = existingToken ?? createAccessToken();
    const result = await submitAccessRequest(createPublicSupabaseClient(), {
      nickname: roblox.name,
      origin: origin as AccessOrigin,
      tokenHash: accessTokenDigest(token, secret),
      ipBucket,
      submitSecret: accessSubmitSecret(),
    });
    reportAccessSubmit(result);
    // Owner 2026-11-30: a new request is announced in the leaders' Discord channel (the owner's switch; best effort, never changes this answer).
    if (result.code === "created") await sendBotNotice(createPublicSupabaseClient(), "access-request", roblox.name, origin === "sheet" ? "из таблицы" : "не из таблицы");
    const headers = new Headers(noStoreHeaders);
    if (["created", "pending", "approved"].includes(result.code) && !existingToken) headers.set("Set-Cookie", buildAccessCookie(token));
    const status = accessSubmitStatus(result.code);
    return Response.json({ ...result, robloxName: roblox.name }, { status, headers });
  } catch (error) {
    console.error("PORTIA access request failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ code: "unavailable", error: "Не удалось отправить заявку. Проверьте соединение и повторите." }, { status: 503, headers: noStoreHeaders });
  }
}
