import { emptyPortiaContent } from "@/lib/portia-content";
import { accessSessionSecret } from "@/lib/access-session";
import { resolveGateFor } from "@/lib/gate-for-request";
import { viewerOf } from "@/lib/access-viewer";
import { contentAccessRequired, contentBodyFor, contentReadable, contentTagFor, contentUnavailable, presentedContentTag, slotKeyFactory, type ContentRow } from "@/lib/content-response";
import { MAX_CONTENT_BODY_BYTES } from "@/lib/content-limits";
import { normalizePortiaContent } from "@/lib/portia-content-normalize";
import { createPublicSupabaseClient, createServerSupabaseClient } from "@/lib/supabase/server";
import { readContentRow, ServerReadError } from "@/lib/server-read";
import { getEditorAccess } from "@/lib/editor-access";
import { catalogSaveRefusal, prepareContentSave } from "@/lib/content-save";
import { closedSectionsOf, contentRefusal } from "@/lib/editor-tabs";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { readLimitedJsonObject } from "@/lib/request-json";
import { droppedMediaKeys, nextMediaTrash, normalizeMediaTrash } from "@/lib/media-cleanup";
import { removeUnusedMedia } from "@/lib/media-cleanup-run";

export const dynamic = "force-dynamic";

const conflictMessage = "Пока вы редактировали, кто-то другой сохранил изменения. Скопируйте свои правки и обновите страницу.";

// Built for each viewer (Phase 24, D-04/D-05/D-06), so no CDN or browser may keep it: every answer is no-store and carries no
// cache tag. The viewer comes from the gate decision only (editor session, then the device cookie). A closed site with no access
// is refused before the content row is read, and the row is read by a signed server function (Phase 25). Owner 2026-11-28 (Netlify → Vercel): the save no longer purges
// the old Netlify copies; Vercel never held a public copy.
export async function GET(request: Request) {
  try {
    const client = await createServerSupabaseClient();
    const decision = await resolveGateFor(request, client);
    const viewer = viewerOf(decision);
    if (!viewer) return Response.json(contentAccessRequired, { status: 401, headers: noStoreHeaders });

    // Phase 25 (SEC-01): the row comes from a signed server function, not from a direct read of the table. A visitor is read
    // with the public key plus the server signature, an editor with their own session. Only the kind of a failure is logged.
    let row: ContentRow;
    try {
      row = await readContentRow(viewer, { session: client, anonymous: () => createPublicSupabaseClient() });
    } catch (error) {
      if (!(error instanceof ServerReadError)) throw error;
      console.error("PORTIA content read failed", error.kind);
      return Response.json(contentUnavailable, { status: 503, headers: noStoreHeaders });
    }

    // Phase 25 (D-22): a visitor with no readable row is refused. Only an editor gets the empty structure, to start filling it.
    if (!viewer.editor && !contentReadable(row)) return Response.json(contentUnavailable, { status: 503, headers: noStoreHeaders });

    const secret = accessSessionSecret();
    const body = contentBodyFor(viewer, row, { slotOf: slotKeyFactory(secret) });
    // Audit 2026-11-27: a poll that presents the tag of this very copy (same revision, save time and viewer) gets a short answer.
    // It is still no-store and still comes after the gate and the read, so a viewer whose level changed gets the whole new copy.
    const tag = contentTagFor(body, secret);
    if (presentedContentTag(request.headers) === tag) return Response.json({ unchanged: true, tag }, { headers: noStoreHeaders });
    return Response.json({ ...body, tag }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("PORTIA content gate check failed", error);
    return Response.json({ error: "Проверка доступа временно недоступна." }, { status: 503, headers: noStoreHeaders });
  }
}

export async function PUT(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: authData } = await supabase.auth.getUser();
    const user = authData.user;
    const access = await getEditorAccess(supabase, user);
    if (!user || !access.canEdit) {
      return Response.json({ error: "У вас нет доступа к редактору." }, { status: 403, headers: noStoreHeaders });
    }

    // Bytes, not characters: the platform limit is in bytes and Cyrillic text is two bytes per character. RLS25-36: the body is read
    // with the limit as it streams in, so a body over it is refused before it is buffered whole or parsed.
    const read = await readLimitedJsonObject(request, MAX_CONTENT_BODY_BYTES);
    if (read.status === "too-large") return Response.json({ error: "Данные слишком большие." }, { status: 413, headers: noStoreHeaders });
    if (read.status !== "ok") return Response.json({ error: "Некорректные данные." }, { status: 400, headers: noStoreHeaders });
    const body = read.value;
    const normalized = normalizePortiaContent(body.content);
    const baseRevision = typeof body.revision === "number" && Number.isInteger(body.revision) && body.revision >= 0 ? body.revision : null;
    if (!normalized || baseRevision === null) {
      return Response.json({ error: "Некорректная структура данных." }, { status: 400, headers: noStoreHeaders });
    }

    // Phase 24, LVL-08 / D-17: a copy built for a viewer is refused before the row is read or written, and the levels of
    // subsections and cards are lifted to their section before the write.
    const prepared = prepareContentSave(normalized, body.content);
    if (prepared.kind === "refuse") return Response.json(prepared.body, { status: prepared.status, headers: noStoreHeaders });

    // The stored copy before the write: a restricted editor is checked against it, and the pictures it shows are compared with the new ones
    // (owner 2026-11-25: a picture nothing uses any more leaves the storage, a week after it was dropped). A failed read fails the save
    // (RLS25-30: a blind write would erase the notes of dropped pictures; the write goes to the same database).
    const restricted = closedSectionsOf(access.openTabs).length > 0;
    const { data: stored, error: readError } = await supabase.from("portia_content").select("payload, revision")
      .eq("id", "main").maybeSingle<{ payload: unknown; revision: number }>();
    if (readError) throw readError;
    // RLS25-55 (2026-11-29, round 3): anyone who is not the owner is judged against the row just read, so a save made on any other revision
    // (older, or a guessed newer one that another save could make real between this read and the write) is a conflict before any check.
    // The restricted editor's sections and the catalog below are therefore always compared with the very copy the write replaces.
    if (!access.canManageEditors && (stored?.revision ?? 0) !== baseRevision) {
      return Response.json({ error: conflictMessage }, { status: 409, headers: noStoreHeaders });
    }
    // The database does not check sections (D-11, accepted risk in PROJECT.md), so a restricted editor is checked here.
    if (restricted) {
      // What the editor's own baseline normalizes to, so equal closed sections compare equal.
      const baseline = normalizePortiaContent(stored?.payload ?? emptyPortiaContent) ?? normalizePortiaContent(emptyPortiaContent);
      if (!baseline) throw new Error("PORTIA empty content failed to normalize");
      const refusal = contentRefusal(baseline, normalized, access.openTabs);
      if (refusal) return Response.json({ error: refusal.error, code: refusal.code, sections: refusal.sections }, { status: refusal.status, headers: noStoreHeaders });
    }

    // RLS25-53 (owner 2026-11-29, round 2): only the owner changes the catalog of virus names; anyone else's save that changes it is refused.
    const catalogRefusal = catalogSaveRefusal({ owner: access.canManageEditors, storedPayload: stored?.payload ?? null, next: prepared.content });
    if (catalogRefusal) return Response.json(catalogRefusal.body, { status: catalogRefusal.status, headers: noStoreHeaders });

    // Save only if nobody else saved since this editor loaded the content; otherwise
    // the older copy would silently overwrite the other editor's work.
    // RLS25-21: the notes of dropped pictures (mediaTrash) are the server's own: kept in the row, never sent to anyone, never taken from the client.
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const storedPayload = stored?.payload ?? null;
    const previousTrash = normalizeMediaTrash(storedPayload && typeof storedPayload === "object" ? (storedPayload as { mediaTrash?: unknown }).mediaTrash : undefined);
    const newText = JSON.stringify(prepared.content);
    const media = nextMediaTrash(previousTrash, droppedMediaKeys(JSON.stringify(storedPayload), newText, supabaseUrl), newText, supabaseUrl, Date.now());
    const payload = media.trash.length ? { ...prepared.content, mediaTrash: media.trash } : prepared.content;
    const row = { payload, revision: baseRevision + 1, updated_at: new Date().toISOString(), updated_by: user.id };
    const { data: saved, error: saveError } = baseRevision === 0
      ? await supabase.from("portia_content").insert({ id: "main", ...row })
          .select("revision, updated_at").maybeSingle<{ revision: number; updated_at: string }>()
      : await supabase.from("portia_content").update(row).eq("id", "main").eq("revision", baseRevision)
          .select("revision, updated_at").maybeSingle<{ revision: number; updated_at: string }>();
    if (!saved && (!saveError || saveError.code === "23505")) {
      return Response.json({ error: conflictMessage }, { status: 409, headers: noStoreHeaders });
    }
    if (saveError || !saved) throw saveError;

    // Owner 2026-11-25: a picture dropped a week ago and still shown nowhere leaves the storage, and so does an upload nobody saved for a week
    // (only an editor with every tab open sweeps, RLS25-26). A picture another place still shows stays. The editor's session removes them, so the
    // Storage policies decide too; it never fails the save.
    await removeUnusedMedia(supabase, { due: media.due, pending: media.trash.map((entry) => `${entry.folder}/${entry.name}`), sweep: !restricted });

    return Response.json(
      { ok: true, revision: saved.revision, updatedAt: saved.updated_at, levelsRaised: prepared.levelsRaised },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    console.error("PORTIA content save failed", error);
    return Response.json({ error: "Не удалось сохранить изменения." }, { status: 500, headers: noStoreHeaders });
  }
}
