import { createHmac, timingSafeEqual } from "node:crypto";

// Owner 2026-11-30: the site and the Portia Discord bot (supabase/migrations/20261130000000_portia_bot_bridge.sql).
// Two server-only secrets:
//   PORTIA_BOT_TOKEN — the bot presents it to /api/bot/* (Authorization: Bearer …); compared in constant time.
//   PORTIA_BOT_SIGNING_SECRET — the site server signs every bot call to the database with it (the row 'bot' of portia_access_secrets holds the
//   same value). The bot never sees it, the database never sees the token.

export const BOT_TOKEN_ENV = "PORTIA_BOT_TOKEN";
export const BOT_SIGNING_SECRET_ENV = "PORTIA_BOT_SIGNING_SECRET";
const MIN_SECRET = 32;

type Env = Record<string, string | undefined>;

/** The signing secret, or null when it is not set (the bridge is off; nothing is signed). */
export function botSigningSecret(env: Env = process.env): string | null {
  const secret = env[BOT_SIGNING_SECRET_ENV]?.trim() ?? "";
  return secret.length >= MIN_SECRET ? secret : null;
}

/** True only for the exact token (≥ 32 characters configured); a missing configuration refuses everyone. */
export function botTokenValid(headers: Headers, env: Env = process.env): boolean {
  const expected = env[BOT_TOKEN_ENV]?.trim() ?? "";
  if (expected.length < MIN_SECRET) return false;
  // Review 2026-11-30 (L5): the bot's token must never be the signing secret (the bot would then sign database calls itself).
  if (expected === env[BOT_SIGNING_SECRET_ENV]?.trim()) return false;
  const header = headers.get("authorization") ?? "";
  const match = /^Bearer ([\x21-\x7e]{1,256})$/u.exec(header);
  if (!match) return false;
  const given = Buffer.from(match[1]);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** HMAC-SHA256 over 'bot-v1|<action>|<body>|<issued_at>' — the same text public.portia_bot_signed builds. */
export function signBot(action: string, body: string, issuedAt: number, secret: string): string {
  return createHmac("sha256", secret).update(`bot-v1|${action}|${body}|${issuedAt}`).digest("hex");
}

export type BotRpcClient = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> };

const nowSeconds = () => Math.floor(Date.now() / 1000);
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export type NoticeTopic = "access-request" | "editor-request" | "promotion-request";

/**
 * A notice for the leaders' Discord channel. Best effort: a missing secret, an old database or a refusal never changes the visitor's answer
 * (the owner's switch is read inside the database). Only the name and a short line leave the site.
 */
export async function sendBotNotice(client: BotRpcClient, topic: NoticeTopic, nickname: string, detail: string, secret = botSigningSecret()): Promise<string> {
  if (!secret) return "off";
  const name = nickname.trim().slice(0, 64);
  const line = detail.trim().slice(0, 200);
  if (!name) return "invalid";
  try {
    const issuedAt = nowSeconds();
    const { data, error } = await client.rpc("portia_bot_notice", { p_topic: topic, p_nickname: name, p_detail: line, p_issued_at: issuedAt, p_signature: signBot("notice", `${topic}|${name}|${line}`, issuedAt, secret) });
    if (error) return "error";
    return isRecord(data) && typeof data.code === "string" ? data.code : "error";
  } catch {
    return "error";
  }
}

// Owner 2026-12-03: 'link' — ask the Discord account given with an access request «это вы?» (supabase/migrations/20261203000000_portia_access_discord.sql).
// Owner 2026-12-07 (bot, step 2): 'tasks' — «вам выданы задания» to the confirmed Discord of the person (supabase/migrations/20261207000000_portia_bot_tasks.sql).
export const BOT_JOB_KINDS = ["promote", "notice", "dm", "link", "tasks"] as const;
export type BotJob = { id: string; kind: (typeof BOT_JOB_KINDS)[number]; payload: Record<string, unknown> };
const isJobKind = (value: unknown): value is BotJob["kind"] => (BOT_JOB_KINDS as readonly unknown[]).includes(value);

/** The jobs the bot takes now (signed claim). Null when the bridge is not configured or the database refused. */
export async function claimBotJobs(client: BotRpcClient, secret = botSigningSecret()): Promise<{ jobs: BotJob[]; dmParticipants: boolean } | null> {
  if (!secret) return null;
  const issuedAt = nowSeconds();
  const { data, error } = await client.rpc("portia_bot_claim", { p_issued_at: issuedAt, p_signature: signBot("claim", "", issuedAt, secret) });
  if (error || !isRecord(data) || data.code !== "ok" || !Array.isArray(data.jobs)) return null;
  const jobs = data.jobs.flatMap((job): BotJob[] => isRecord(job) && typeof job.id === "string" && isJobKind(job.kind) && isRecord(job.payload)
    ? [{ id: job.id, kind: job.kind, payload: job.payload }] : []);
  return { jobs, dmParticipants: data.dmParticipants !== false };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Review 2026-11-30 (M1): the whole result keeps within what the database stores — at most 1200 characters of text in all, cut by code points. */
const RESULT_TEXT_BUDGET = 1200;

/** The bot's answer for one job: { id, ok, result } with a small object of strings, numbers and booleans. */
export function parseBotFinish(value: unknown): { id: string; ok: boolean; result: Record<string, string | number | boolean> } | null {
  if (!isRecord(value) || typeof value.id !== "string" || !uuidPattern.test(value.id) || typeof value.ok !== "boolean" || !isRecord(value.result)) return null;
  let budget = RESULT_TEXT_BUDGET;
  const entries = Object.entries(value.result).slice(0, 8).flatMap(([key, item]): [string, string | number | boolean][] => {
    if (!/^[a-zA-Z]{1,32}$/u.test(key)) return [];
    if (typeof item === "string") {
      const text = Array.from(item).slice(0, Math.max(0, Math.min(400, budget))).join("");
      budget -= Array.from(text).length;
      return [[key, text]];
    }
    if ((typeof item === "number" && Number.isFinite(item)) || typeof item === "boolean") return [[key, item]];
    return [];
  });
  return { id: value.id.toLowerCase(), ok: value.ok, result: Object.fromEntries(entries) };
}

export async function finishBotJob(client: BotRpcClient, finish: NonNullable<ReturnType<typeof parseBotFinish>>, secret = botSigningSecret()): Promise<string> {
  if (!secret) return "off";
  const issuedAt = nowSeconds();
  // The exact text signed is the text sent; the database parses it after the signature check.
  const result = JSON.stringify(finish.result);
  const { data, error } = await client.rpc("portia_bot_finish", { p_job_id: finish.id, p_ok: finish.ok, p_result: result, p_issued_at: issuedAt, p_signature: signBot("finish", `${finish.id}|${finish.ok}|${result}`, issuedAt, secret) });
  if (error || !isRecord(data) || typeof data.code !== "string") return "error";
  return data.code;
}

/** Owner 2026-11-30: a person admitted «из таблицы» who is no longer in the sheet at all loses access (signed; the database checks the origin). */
export async function autoRevokeAccess(client: BotRpcClient, nicknameKey: string, secret = botSigningSecret()): Promise<string> {
  if (!secret) return "off";
  try {
    const issuedAt = nowSeconds();
    const { data, error } = await client.rpc("portia_access_auto_revoke", { p_nickname_key: nicknameKey, p_issued_at: issuedAt, p_signature: signBot("auto-revoke", nicknameKey, issuedAt, secret) });
    if (error || !isRecord(data) || typeof data.code !== "string") return "error";
    return data.code;
  } catch {
    return "error";
  }
}

/** Review 2026-11-30 (M2): a person seen in the sheet again — the watch of the database ends (signed; best effort). */
export async function markSheetSeen(client: BotRpcClient, nicknameKey: string, secret = botSigningSecret()): Promise<string> {
  if (!secret) return "off";
  try {
    const issuedAt = nowSeconds();
    const { data, error } = await client.rpc("portia_access_sheet_seen", { p_nickname_key: nicknameKey, p_issued_at: issuedAt, p_signature: signBot("sheet-seen", nicknameKey, issuedAt, secret) });
    if (error || !isRecord(data) || typeof data.code !== "string") return "error";
    return data.code;
  } catch {
    return "error";
  }
}

/** A roster too small to be the real sheet (a broken or half-read sheet) never revokes anyone. */
export const MIN_ROSTER_FOR_REVOKE = 5;

/**
 * Owner 2026-12-03: the Discord the person gave with an access request, written to the pending request of THIS device (nickname key and token
 * hash, review L1), signed; best effort — the request itself is already made. The database asks the bot to confirm it with the owner of that
 * Discord account, within its caps (review M1); a capped handle is stored and not asked.
 */
export async function setAccessDiscord(client: BotRpcClient, nicknameKey: string, tokenHash: string, discord: string, secret = botSigningSecret()): Promise<string> {
  if (!secret) return "off";
  try {
    const issuedAt = nowSeconds();
    const { data, error } = await client.rpc("portia_access_set_discord", { p_nickname_key: nicknameKey, p_token_hash: tokenHash, p_discord: discord, p_issued_at: issuedAt, p_signature: signBot("discord", `${nicknameKey}|${tokenHash}|${discord}`, issuedAt, secret) });
    if (error || !isRecord(data) || typeof data.code !== "string") return "error";
    return data.code;
  } catch {
    return "error";
  }
}

/** The press: which question (the link job, review L2), who pressed (the id and the current username, review L3) and the answer. */
export type DiscordAnswer = { jobId: string; discordId: string; username: string; confirmed: boolean };

export function parseDiscordAnswer(value: unknown): DiscordAnswer | null {
  if (!isRecord(value) || typeof value.jobId !== "string" || !uuidPattern.test(value.jobId)) return null;
  if (typeof value.discordId !== "string" || !/^[0-9]{17,20}$/u.test(value.discordId) || typeof value.confirmed !== "boolean") return null;
  if (typeof value.username !== "string" || !/^[a-z0-9_.]{2,32}$/u.test(value.username)) return null;
  return { jobId: value.jobId.toLowerCase(), discordId: value.discordId, username: value.username, confirmed: value.confirmed };
}

/** Writes the answer (signed). The exact text signed is the text the database rebuilds: «<job>|<id>|<username>|<true|false>». */
export async function answerAccessDiscord(client: BotRpcClient, answer: DiscordAnswer, secret = botSigningSecret()): Promise<{ code: string; nickname?: string; discord?: string }> {
  if (!secret) return { code: "off" };
  const issuedAt = nowSeconds();
  const body = `${answer.jobId}|${answer.discordId}|${answer.username}|${answer.confirmed}`;
  const { data, error } = await client.rpc("portia_access_discord_answer", { p_job_id: answer.jobId, p_discord_id: answer.discordId, p_username: answer.username, p_confirmed: answer.confirmed, p_issued_at: issuedAt, p_signature: signBot("discord-answer", body, issuedAt, secret) });
  if (error || !isRecord(data) || typeof data.code !== "string") return { code: "error" };
  return { code: data.code, ...(typeof data.nickname === "string" ? { nickname: data.nickname } : {}), ...(typeof data.discord === "string" ? { discord: data.discord } : {}) };
}

/** Owner 2026-12-07 (bot, step 2): the tasks of the person behind a confirmed Discord account — what «/задания» answers. */
export type BotTasks =
  | { code: "ok"; nickname: string; status: string; targetTitleId?: string; tasks: string[] }
  | { code: "not-linked" | "invalid" | "off" | "error" | "unauthorized" };

/** Reads them (signed over the account id). Only the id of the member who asked is ever passed: Discord vouches for it, the bot cannot be fooled by a name. */
export async function readBotTasks(client: BotRpcClient, discordId: string, secret = botSigningSecret()): Promise<BotTasks> {
  if (!secret) return { code: "off" };
  if (!/^[0-9]{17,20}$/u.test(discordId)) return { code: "invalid" };
  try {
    const issuedAt = nowSeconds();
    const { data, error } = await client.rpc("portia_bot_tasks", { p_discord_id: discordId, p_issued_at: issuedAt, p_signature: signBot("tasks", discordId, issuedAt, secret) });
    if (error || !isRecord(data)) return { code: "error" };
    if (data.code === "not-linked" || data.code === "invalid" || data.code === "unauthorized") return { code: data.code };
    if (data.code !== "ok" || typeof data.nickname !== "string" || typeof data.status !== "string" || !Array.isArray(data.tasks)) return { code: "error" };
    const tasks = data.tasks.filter((task): task is string => typeof task === "string").slice(0, 50).map((task) => Array.from(task).slice(0, 1000).join(""));
    return { code: "ok", nickname: data.nickname, status: data.status, ...(typeof data.targetTitleId === "string" ? { targetTitleId: data.targetTitleId } : {}), tasks };
  } catch {
    return { code: "error" };
  }
}
