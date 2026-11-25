"use client";

import type { ReactNode, Ref } from "react";
import { PEOPLE_TABS } from "@/lib/live-edit";

// Editor B «Прямо на сайте» (owner 2026-11-25, phase 1): the one calm frame of every tab of the editor. One top bar: the tabs in two groups (the content of the site |
// the people and the access), on the right a quiet hint on the tabs that are the site itself, «↶» and «Сохранить», which turns teal only while something is unsaved.
// No counters and no dots: the button says it. The reasons of a refused save stand as short lines under the bar. On a phone the buttons go to a bar at the bottom
// (EditorSaveBar). The texts live here, so the guarded editor file only passes values (D-58).

export const frameCopy = {
  nav: "Разделы редактора",
  siteGroup: "Содержимое сайта",
  peopleGroup: "Люди и доступ",
  hint: "Нажмите на текст или фото, чтобы изменить",
  undo: "Отменить последнее действие",
  undoTitle: "Шаг назад · Ctrl+Z (вперёд · Ctrl+Y)",
  save: "Сохранить",
  saving: "Сохраняем…",
  saved: "Сохранено",
  saveTitle: "Сохранить · Ctrl+S",
  discard: "Сбросить",
  discardTitle: "Вернуть последнее сохранённое",
  failed: (label: string) => `${label}, не сохранено`,
  bar: "Сохранение",
  fields: "Поля и уровни",
  fieldsTitle: "Уровни и редкие поля раздела — пока в форме",
} as const;

export type EditorSaveControls = {
  dirty: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onSave: () => void;
  onDiscard: () => void;
  saving: boolean;
  /** A body the server would refuse (too large, a quest that ends before it starts): the button stays grey, the reason is a line under the bar. */
  blocked: boolean;
  /** The last answer of a save that went through and nothing typed since. */
  saved: boolean;
};

function SaveControls({ save }: { save: EditorSaveControls }) {
  const ready = save.dirty && !save.blocked;
  return <>
    {save.dirty && <button type="button" className="editor-discard" title={frameCopy.discardTitle} aria-disabled={save.saving || undefined} onClick={() => { if (!save.saving) save.onDiscard(); }}>{frameCopy.discard}</button>}
    <button type="button" className="editor-undo" aria-label={frameCopy.undo} title={frameCopy.undoTitle} disabled={!save.canUndo} onClick={save.onUndo}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></svg>
    </button>
    <button type="button" className="editor-save" data-ready={ready || undefined} disabled={!ready} aria-disabled={save.saving || undefined} title={frameCopy.saveTitle} onClick={() => { if (!save.saving) save.onSave(); }}>
      {save.saving ? frameCopy.saving : save.saved && !save.dirty ? frameCopy.saved : frameCopy.save}
    </button>
  </>;
}

const isPeople = (id: string) => (PEOPLE_TABS as readonly string[]).includes(id);

export function EditorTopBar({ tabs, active, onSelect, navRef, failed, errorIdBase, badge, hint, fields, save, messages }: {
  tabs: readonly (readonly [string, string])[];
  active: string;
  onSelect: (id: string) => void;
  navRef?: Ref<HTMLElement>;
  /** The tabs whose section the server refused in the last save; each is linked to its error line. */
  failed: readonly string[];
  errorIdBase: string;
  badge?: (id: string) => ReactNode;
  /** True on a tab that is the site itself: the quiet hint «Нажмите на текст или фото…». */
  hint: boolean;
  /** Phase 1: the chip that still opens the old fields of a site tab (levels and rare settings not on the page yet). */
  fields?: { on: boolean; onToggle: () => void } | null;
  save: EditorSaveControls;
  messages: ReactNode[];
}) {
  const site = tabs.filter(([id]) => !isPeople(id));
  const people = tabs.filter(([id]) => isPeople(id));
  const tab = ([id, label]: readonly [string, string]) => {
    const refused = failed.includes(id);
    return <button key={id} type="button" data-tab-id={id} data-save-error={refused || undefined} className={active === id ? "active" : ""} aria-current={active === id ? "page" : undefined} aria-describedby={refused ? `${errorIdBase}-${id}` : undefined} aria-label={refused ? frameCopy.failed(label) : undefined} onClick={() => onSelect(id)}>
      {label}{badge?.(id)}
    </button>;
  };
  const shown = messages.filter(Boolean);
  return <>
    <div className="editor-topbar">
      <nav className="editor-tabs editor-topbar-tabs" aria-label={frameCopy.nav} ref={navRef}>
        {site.length > 0 && <span className="editor-tab-group" role="group" aria-label={frameCopy.siteGroup}>{site.map(tab)}</span>}
        {site.length > 0 && people.length > 0 && <span className="editor-tab-divider" aria-hidden="true" />}
        {people.length > 0 && <span className="editor-tab-group" role="group" aria-label={frameCopy.peopleGroup}>{people.map(tab)}</span>}
      </nav>
      <div className="editor-topbar-end">
        {/* While something is unsaved the teal button says enough; the hint gives its room to «Сбросить», so the tabs keep one row. */}
        {hint && !save.dirty && <span className="editor-topbar-hint">{frameCopy.hint}</span>}
        {fields && <button type="button" className="editor-fields-chip" aria-pressed={fields.on} title={frameCopy.fieldsTitle} onClick={fields.onToggle}>{frameCopy.fields}</button>}
        <div className="editor-topbar-save" role="group" aria-label={frameCopy.bar}><SaveControls save={save} /></div>
      </div>
    </div>
    {shown.length > 0 && <div className="editor-topbar-messages">{shown.map((message, index) => <p key={index} className="etab-message" role="alert">{message}</p>)}</div>}
  </>;
}

/** On a phone the buttons of the top bar stand at the bottom of the window, where the thumb is; on a computer this bar is not shown. */
export function EditorSaveBar({ save }: { save: EditorSaveControls }) {
  return <div className="editor-savebar" role="group" aria-label={frameCopy.bar}><SaveControls save={save} /></div>;
}
