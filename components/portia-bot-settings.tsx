"use client";

import { useEffect, useState } from "react";

// Owner 2026-11-30: «сообщения о заявках нравятся, но чтобы их можно было выключить на самом сайте». The owner's switches of the Portia Discord bot in
// «Доступ»: notices of access requests, of promotion requests, private messages to participants; and whether the bot answers at all.

type Settings = { notifyAccess: boolean; notifyPromotion: boolean; dmParticipants: boolean; queued?: number; lastFinishedAt?: string | null };
type Flag = "notifyAccess" | "notifyPromotion" | "dmParticipants";

const labels: Record<Flag, { title: string; hint: string }> = {
  notifyAccess: { title: "Заявки на доступ", hint: "Сообщение руководителям в Discord" },
  notifyPromotion: { title: "Заявки на повышение", hint: "Сообщение руководителям в Discord" },
  dmParticipants: { title: "Личные сообщения участникам", hint: "«Вас повысили» и другие" },
};

const timeFormat = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function BotSettingsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let stopped = false;
    void fetch("/api/bot/settings", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { settings?: Settings; error?: string } | null;
        if (stopped) return;
        if (response.ok && body?.settings) setSettings(body.settings);
        else setNote(body?.error ?? "Настройки бота временно недоступны.");
      })
      .catch(() => { if (!stopped) setNote("Настройки бота временно недоступны."); });
    return () => { stopped = true; };
  }, []);
  const toggle = async (flag: Flag) => {
    if (!settings || busy) return;
    const before = settings;
    const next = { ...settings, [flag]: !settings[flag] };
    setSettings(next);
    setBusy(true);
    setNote("");
    try {
      const response = await fetch("/api/bot/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notifyAccess: next.notifyAccess, notifyPromotion: next.notifyPromotion, dmParticipants: next.dmParticipants }) });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        setSettings(before);
        setNote(body?.error ?? "Не сохранилось.");
      }
    } catch {
      setSettings(before);
      setNote("Нет связи с сервером.");
    } finally {
      setBusy(false);
    }
  };
  const last = settings?.lastFinishedAt ? Date.parse(settings.lastFinishedAt) : Number.NaN;
  return <section className="bot-settings" aria-labelledby="bot-settings-title">
    <header>
      <h3 id="bot-settings-title">DISCORD-БОТ</h3>
      {settings && <span className="bot-settings-state">{Number.isFinite(last) ? `Бот отвечал ${timeFormat.format(new Date(last))}` : "Бот ещё не отвечал"}{settings.queued ? ` · в очереди ${settings.queued}` : ""}</span>}
    </header>
    {settings ? <div className="bot-settings-flags">
      {(Object.keys(labels) as Flag[]).map((flag) => <label key={flag} className="bot-settings-flag">
        <input type="checkbox" role="switch" checked={settings[flag]} disabled={busy} onChange={() => void toggle(flag)} />
        <span><b>{labels[flag].title}</b><small>{labels[flag].hint}</small></span>
      </label>)}
    </div> : !note && <p className="bot-settings-note">Загрузка…</p>}
    {note && <p className="bot-settings-note" role="status">{note}</p>}
  </section>;
}
