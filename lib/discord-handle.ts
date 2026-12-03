// Owner 2026-12-03: «человеку нужно кидать свой Discord username/id в запросе доступа». The handle the person gives with an access request: the
// unique Discord username (2–32: a–z, 0–9, «_», «.», no «..»; the old «name#1234» names are gone) or the numeric user id (17–20 digits).
// It proves nothing by itself — anyone can type someone else's — so the bot asks THAT account in a private message «это вы?», and only a press
// of «Это я» links it (lib/bot-bridge.ts, supabase/migrations/20261203000000_portia_access_discord.sql).

export const DISCORD_HANDLE_PATTERN = /^(?:(?!.*\.\.)[a-z0-9_.]{2,32}|[0-9]{17,20})$/u;
export const DISCORD_HANDLE_HINT = "Укажите свой Discord: имя пользователя (например, portia_fan) или ID из цифр.";
export const DISCORD_OLD_TAG_HINT = "Старые имена вида name#1234 Discord отменил — укажите новое имя пользователя без #.";

/** The handle as stored (lowercase, without «@» and spaces), or a reason it is not one. */
export function parseDiscordHandle(raw: unknown): { ok: true; handle: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: DISCORD_HANDLE_HINT };
  const text = raw.trim().replace(/^@/u, "").trim().toLowerCase();
  if (/#\d{4}$/u.test(text)) return { ok: false, error: DISCORD_OLD_TAG_HINT };
  return DISCORD_HANDLE_PATTERN.test(text) ? { ok: true, handle: text } : { ok: false, error: DISCORD_HANDLE_HINT };
}

/** A numeric handle is the user id itself; a name is looked up by the bot among the members of the Portia server. */
export const isDiscordId = (handle: string) => /^[0-9]{17,20}$/u.test(handle);
