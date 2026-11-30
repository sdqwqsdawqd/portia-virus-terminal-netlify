import { noStoreHeaders } from "@/lib/portia-cdn";
import { findPromotionRosterEntry, loadPromotionRoster } from "@/lib/portia-promotion-sheet";
import { parsePromotionReviewerCommand, promotionCleanupPreview, promotionReviewerSourcePolicy, requirePromotionReviewer } from "@/lib/portia-promotion-reviewer";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const denied = (status: "forbidden" | "unavailable") => Response.json(
  status === "forbidden" ? { error: "Вкладка «Повышение» для вас закрыта." } : { error: "Проверка доступа временно недоступна." },
  { status: status === "forbidden" ? 403 : 503, headers: noStoreHeaders },
);

async function reviewerState(supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>) {
  const { data, error } = await supabase.rpc("portia_promo_reviewer_state");
  return error ? null : data;
}

// Audit 2026-11-27 (RLS25-37): a thrown error (session, network, database client, sheet) answers a generic JSON with no-store, never
// an HTML error page; only the name of the error is logged. A read answers 503 (try again), a command 500 (it was not done).
async function guarded(action: "read" | "command", run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    console.error(`PORTIA promotion reviewer ${action} failed`, error instanceof Error ? error.name : "unknown");
    return action === "read"
      ? Response.json({ error: "Проверка доступа временно недоступна.", code: "reviewer-unavailable" }, { status: 503, headers: noStoreHeaders })
      : Response.json({ error: "Команда не выполнена.", code: "command-failed" }, { status: 500, headers: noStoreHeaders });
  }
}

export async function GET() {
  return guarded("read", () => readReviewer());
}

export async function POST(request: Request) {
  return guarded("command", () => commandReviewer(request));
}

async function readReviewer(): Promise<Response> {
  const supabase = await createServerSupabaseClient();
  const auth = await requirePromotionReviewer(supabase);
  if (auth.status !== "allowed") return denied(auth.status);
  const state = await reviewerState(supabase);
  if (state === null) return Response.json({ error: "База повышения ещё не обновлена.", code: "pending-database" }, { status: 503, headers: noStoreHeaders });
  const source = await loadPromotionRoster();
  const row = state && typeof state === "object" && !Array.isArray(state) ? state as Record<string, unknown> : {};
  // Owner 2026-11-30: the jobs of the Discord bot for «ПОВЫСИТЬ» (an old database without the bridge answers none).
  const bot = await supabase.rpc("portia_bot_promotion_jobs");
  return Response.json({ ...row, botJobs: !bot.error && Array.isArray(bot.data) ? bot.data : [], sourceStatus: source.status, cleanup: source.status === "ok" ? promotionCleanupPreview(state, new Date()) : [] }, { headers: noStoreHeaders });
}

async function rosterStillMatches(state: unknown, kind: string, requestId: string) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return "unavailable" as const;
  const rows = (state as Record<string, unknown>)[kind === "ordinary" ? "ordinary" : "qualification"];
  if (!Array.isArray(rows)) return "unavailable" as const;
  const row = rows.find((item) => item && typeof item === "object" && (item as Record<string, unknown>).requestId === requestId) as Record<string, unknown> | undefined;
  if (!row || typeof row.nickname !== "string" || typeof row.titleId !== "string") return "changed" as const;
  const roster = await loadPromotionRoster();
  if (roster.status !== "ok") return "unavailable" as const;
  const entry = findPromotionRosterEntry(roster.roster, row.nickname);
  return entry?.titleId === row.titleId ? "ok" as const : "changed" as const;
}

async function commandReviewer(request: Request): Promise<Response> {
  const supabase = await createServerSupabaseClient();
  const auth = await requirePromotionReviewer(supabase);
  if (auth.status !== "allowed") return denied(auth.status);
  // Audit 2026-11-27: a command is a few ids and a short note; the body is read with a limit before it is buffered or parsed.
  const command = parsePromotionReviewerCommand(await parseLimitedJsonObject(request, 16 * 1024));
  if (!command) return Response.json({ error: "Некорректная команда." }, { status: 400, headers: noStoreHeaders });
  if ((command.action === "reset-device" || command.action === "delete-request") && !auth.access.canManageEditors) {
    return Response.json({ error: command.action === "delete-request" ? "Удаление запроса доступно только владельцу." : "Сброс привязки доступен только владельцу.", code: command.action === "delete-request" ? "delete-forbidden" : "reset-forbidden" }, { status: 403, headers: noStoreHeaders });
  }

  // Audit 2026-11-27: a reviewer's command reads the sheet as it is now (and refreshes the server copy the polls read).
  const source = await loadPromotionRoster(undefined, { fresh: true });
  if (promotionReviewerSourcePolicy(command.action, source.status) === "block") {
    return Response.json({ error: "Список участников временно недоступен. Состояние запроса сохранено.", code: "source-unavailable" }, { status: 503, headers: noStoreHeaders });
  }

  // Owner 2026-11-30: «ПОВЫСИТЬ» queues the promotion for the Discord bot; the database takes the nickname and the titles from the request itself.
  if (command.action === "promote") {
    // Review 2026-11-30 (H1c): as for «Зачесть задания» — the title in the sheet must still be the one the request was made from.
    const roster = await rosterStillMatches(await reviewerState(supabase), command.kind, command.requestId);
    if (roster === "unavailable") return Response.json({ error: "Список участников временно недоступен." }, { status: 503, headers: noStoreHeaders });
    if (roster === "changed") return Response.json({ error: "Звание в таблице уже изменилось. Обновите запрос." }, { status: 409, headers: noStoreHeaders });
    const { data, error } = await supabase.rpc("portia_bot_enqueue_promote", { p_request_id: command.requestId });
    if (error) return Response.json({ error: error.code === "42883" || error.code === "PGRST202" ? "Связь с ботом заработает после применения SQL." : "Команда не выполнена.", code: error.code === "42883" || error.code === "PGRST202" ? "pending-database" : "command-failed" }, { status: error.code === "42883" || error.code === "PGRST202" ? 503 : 403, headers: noStoreHeaders });
    const code = data && typeof data === "object" && !Array.isArray(data) ? (data as { code?: unknown }).code : null;
    if (code === "queued") return Response.json({ ok: true, state: await reviewerState(supabase) }, { headers: noStoreHeaders });
    const message = code === "already-queued" ? "Повышение уже передано боту." : code === "already-done" ? "Бот уже повысил по этому запросу." : code === "not-ready" ? "Сначала зачтите задания." : "Запрос не найден.";
    return Response.json({ error: message, code: typeof code === "string" ? code : "not-found", state: await reviewerState(supabase) }, { status: 409, headers: noStoreHeaders });
  }

  if (command.action === "approve-task") {
    const state = await reviewerState(supabase);
    const roster = await rosterStillMatches(state, command.kind, command.requestId);
    if (roster === "unavailable") return Response.json({ error: "Список участников временно недоступен." }, { status: 503, headers: noStoreHeaders });
    if (roster === "changed") return Response.json({ error: "Звание или доступ участника изменились. Обновите запрос." }, { status: 409, headers: noStoreHeaders });
  }

  const rpc = command.action === "claim"
    ? ["portia_promo_claim_request", { p_kind: command.kind, p_request_id: command.requestId }]
    : command.action === "release" || command.action === "force-release"
      ? ["portia_promo_release_request", { p_kind: command.kind, p_request_id: command.requestId, p_force: command.action === "force-release" }]
      : command.action === "reject"
        ? ["portia_promo_reject_request", { p_kind: command.kind, p_request_id: command.requestId, p_internal_note: command.note }]
        : command.action === "delete-request"
          ? ["portia_promo_delete_request", { p_kind: command.kind, p_request_id: command.requestId }]
        : command.action === "approve-task"
          ? ["portia_promo_approve_assignment", { p_request_id: command.requestId }]
          : command.action === "override-failure"
            ? ["portia_promo_override_failure", { p_attempt_id: command.attemptId }]
            : command.action === "release-retake"
              ? ["portia_promo_release_retake", { p_attempt_id: command.attemptId }]
              : command.action === "grade-answer"
                ? ["portia_promo_grade_answer", { p_answer_id: command.answerId, p_correct: command.correct }]
                : command.action === "finalize-attempt"
                  ? ["portia_promo_finalize_attempt", { p_attempt_id: command.attemptId, p_passed: command.passed, p_percent: command.percent, p_retake_days: command.retakeDays }]
                  : ["portia_promo_reset_device", { p_nickname_key: (command as { action: "reset-device"; nicknameKey: string }).nicknameKey }];
  const { data, error } = await supabase.rpc(rpc[0] as string, rpc[1] as Record<string, unknown>);
  if (error) return Response.json({ error: "Команда не выполнена.", code: error.code === "42883" ? "pending-database" : "command-failed" }, { status: error.code === "42883" ? 503 : 403, headers: noStoreHeaders });
  if (data !== true) return command.action === "reset-device"
    ? Response.json({ error: "Активная привязка для этого ника не найдена.", code: "binding-not-found", state: await reviewerState(supabase) }, { status: 409, headers: noStoreHeaders })
    : Response.json({ error: "Состояние уже изменилось другим проверяющим.", code: "claim-conflict", state: await reviewerState(supabase) }, { status: 409, headers: noStoreHeaders });
  return Response.json({ ok: true, state: await reviewerState(supabase) }, { headers: noStoreHeaders });
}
