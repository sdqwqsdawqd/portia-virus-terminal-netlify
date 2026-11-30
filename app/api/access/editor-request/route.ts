import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { accessIpBucket, accessSessionSecret, accessSubmitSecret, accessTokenDigest, buildAccessCookie, readAccessToken } from "@/lib/access-session";
import { resolveEditorRequest, submitAccessRequest } from "@/lib/access-store";
import { sendBotNotice } from "@/lib/bot-bridge";
import { editorRequestToken } from "@/lib/access-identity";
import { clientAddressRefusal, platformAddressMissing } from "@/lib/client-ip";
import { getEditorAccess } from "@/lib/editor-access";
import { parseNicknameInput } from "@/lib/nickname";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { lookupRobloxUser, robloxRefusal, robloxUsernameProblem } from "@/lib/roblox-username";
import { createPublicSupabaseClient, createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function editorClient() {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.auth.getUser();
  if (isAuthRetryableFetchError(error)) return { status: 503 as const };
  const access = await getEditorAccess(client, data.user);
  if (access.unavailable) return { status: 503 as const };
  if (!access.canEdit) return { status: 403 as const };
  return { client };
}

// RLS25-62: every error of this route carries a `code`, like the access request route.
function editorGateRefusal(status: 403 | 503) {
  return Response.json(
    { code: status === 403 ? "forbidden" : "unavailable", error: "Доступ редактора не подтверждён." },
    { status, headers: noStoreHeaders },
  );
}

export async function GET(request: Request) {
  try {
    const verified = await editorClient();
    if (!verified.client) return editorGateRefusal(verified.status);
    const token = readAccessToken(request.headers);
    const state = token ? await resolveEditorRequest(verified.client, accessTokenDigest(token, accessSessionSecret())) : { state: "none" };
    return Response.json(state, { headers: noStoreHeaders });
  } catch (error) {
    console.error("PORTIA editor request status failed", error);
    return Response.json({ code: "unavailable", error: "Проверка заявки временно недоступна." }, { status: 503, headers: noStoreHeaders });
  }
}

export async function POST(request: Request) {
  try {
    const verified = await editorClient();
    if (!verified.client) return editorGateRefusal(verified.status);
    const body = await parseLimitedJsonObject(request, 1024);
    const parsed = parseNicknameInput(body?.nickname);
    const formatProblem = robloxUsernameProblem(body?.nickname);
    if (!parsed || formatProblem) return Response.json({ code: "invalid", error: formatProblem ?? "Проверьте ник Roblox." }, { status: 400, headers: noStoreHeaders });
    // RLS25-59: on Vercel no valid platform address → 503, never the shared "unknown" bucket.
    if (platformAddressMissing(request.headers)) return Response.json(clientAddressRefusal(), { status: 503, headers: noStoreHeaders });
    const secret = accessSessionSecret();
    const ipBucket = accessIpBucket(request.headers, secret);
    // Owner 2026-11-29: only a real Roblox account, after the editor gate and the format; fail-closed; the canonical name is stored.
    const roblox = await lookupRobloxUser(parsed.nickname, ipBucket);
    if (roblox.status !== "found") {
      const refusal = robloxRefusal(roblox);
      return Response.json(refusal.body, { status: refusal.status, headers: noStoreHeaders });
    }
    const existing = readAccessToken(request.headers);
    const ownStatus = existing ? await resolveEditorRequest(verified.client, accessTokenDigest(existing, secret)) : { state: "none" } as const;
    const token = editorRequestToken(existing, ownStatus);
    const result = await submitAccessRequest(verified.client, {
      nickname: roblox.name, origin: "sheet", tokenHash: accessTokenDigest(token, secret),
      ipBucket, submitSecret: accessSubmitSecret(),
    });
    // Owner 2026-11-30: a new request of a leader is announced in Discord too (best effort).
    if (result.code === "created") await sendBotNotice(createPublicSupabaseClient(), "editor-request", roblox.name, "заявка редактора");
    const headers = new Headers(noStoreHeaders);
    if (["created", "pending", "approved"].includes(result.code) && token !== existing) headers.set("Set-Cookie", buildAccessCookie(token));
    const status = ["created", "pending", "approved"].includes(result.code) ? 200
      : result.code === "invalid" ? 400 : result.code === "throttled" ? 429 : result.code === "cooldown" ? 409 : 503;
    return Response.json({ ...result, robloxName: roblox.name }, { status, headers });
  } catch (error) {
    console.error("PORTIA editor request failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ code: "unavailable", error: "Не удалось отправить заявку. Повторите позже." }, { status: 503, headers: noStoreHeaders });
  }
}
