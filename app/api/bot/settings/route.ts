import { noStoreHeaders } from "@/lib/portia-cdn";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner 2026-11-30: the switches of the Discord bot («Сообщения о заявках», «Сообщения о повышении», «ЛС участникам»). The database decides who may
// read (owner, reviewers of «Повышение», «Пользователи») and who may change (the owner only); this route only carries the call.

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: noStoreHeaders });
const failure = (error: { code?: string } | null) => error?.code === "42883" || error?.code === "PGRST202"
  ? answer({ code: "pending-database", error: "Связь с ботом заработает после применения SQL." }, 503)
  : answer({ code: "forbidden", error: "Настройки бота меняет только владелец." }, 403);

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("portia_bot_settings_get");
    if (error) return failure(error);
    return answer({ code: "ok", settings: data });
  } catch {
    return answer({ code: "unavailable", error: "Настройки бота временно недоступны." }, 503);
  }
}

export async function PUT(request: Request) {
  try {
    const body = await parseLimitedJsonObject(request, 1024);
    const flags = ["notifyAccess", "notifyPromotion", "dmParticipants"] as const;
    if (!body || flags.some((flag) => typeof body[flag] !== "boolean")) return answer({ code: "invalid", error: "Некорректные настройки." }, 400);
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("portia_bot_settings_set", { p_notify_access: body.notifyAccess, p_notify_promotion: body.notifyPromotion, p_dm_participants: body.dmParticipants });
    if (error) return failure(error);
    return answer({ code: "ok", result: data });
  } catch {
    return answer({ code: "unavailable", error: "Настройки бота временно недоступны." }, 503);
  }
}
