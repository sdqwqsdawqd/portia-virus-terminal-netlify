import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getEditorAccess, normalizeEditorEmail } from "@/lib/editor-access";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { noStoreHeaders } from "@/lib/portia-cdn";

export const dynamic = "force-dynamic";

// Owner 2026-12-08 («в доступе я мог бы сбрасывать пароли, люди просто его забывают»): the owner asks Supabase to email an editor of the list a
// link to set a new password. Nobody's password is set or seen here: without the service key the site can only send the standard recovery
// email; the link opens /auth/confirm (one-time code) and then /owner-login/reset in the editor's own browser.
const answer = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: noStoreHeaders });

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data } = await supabase.auth.getUser();
    const access = await getEditorAccess(supabase, data.user);
    if (!data.user || !access.canManageEditors) return answer({ error: "Сбрасывать пароли может только владелец." }, 403);
    const body = await parseLimitedJsonObject(request, 1024);
    const email = typeof body?.email === "string" ? normalizeEditorEmail(body.email) : "";
    if (!email) return answer({ error: "Некорректный email." }, 400);
    // Only an email of the editors' list: the owner's button never becomes a way to email anyone.
    const { data: row, error: rowError } = await supabase.from("portia_editors").select("email").eq("email", email).maybeSingle();
    if (rowError) return answer({ error: "Список редакторов недоступен. Повторите позже." }, 503);
    if (!row) return answer({ error: "Этого email нет в списке редакторов." }, 404);
    const redirectTo = `${new URL(request.url).origin}/owner-login/reset`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      const limited = error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit";
      return answer({ error: limited ? "Письма отправлялись слишком часто. Подождите и повторите." : "Не удалось отправить письмо. Повторите позже." }, limited ? 429 : 502);
    }
    return answer({ code: "sent", message: `Письмо со ссылкой для нового пароля отправлено на ${email}.` });
  } catch (error) {
    console.error("PORTIA password reset failed", error instanceof Error ? error.name : "unknown");
    return answer({ error: "Не удалось отправить письмо. Повторите позже." }, 500);
  }
}
