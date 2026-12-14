"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { GuideApp } from "@/components/portia-desktop-documents";
import { RowBadges, ScientistDocument, VirusRecord } from "@/components/portia-desktop-dossier";
import { BroadcastCard, BroadcastsHeader, InfoArticle, broadcastTabs } from "@/components/portia-desktop-info";
import { TrashFileRow, TrashHeader, TrashListHead, TrashViewer, type TrashEntry } from "@/components/portia-desktop-trash";
import { RedactedPlaceholder } from "@/components/portia-redacted";
import { RichLinkPresentContext } from "@/components/portia-virus-card";
import { linkTargetPresent } from "@/lib/link-pages";
import { ArchiveEmpty, ArchiveSectionTabs, CombinationsBrowser } from "@/components/portia-desktop-combinations";
import { archiveWords, sectionPlaceholders, sectionViruses, type ArchiveSection } from "@/lib/virus-combinations";
import { emptyCopy } from "@/lib/app-state";
import { broadcastFeed, localDateKey, type BroadcastTab } from "@/lib/broadcasts";
import { levelCopy } from "@/lib/level-copy";
import { mergePlaceholders } from "@/lib/level-placeholders";
import { PREVIEW_LEVELS, previewContentAtLevel } from "@/lib/level-preview";
import { findInfo, type PortiaContent } from "@/lib/portia-content";

// 26.2-15 (owner 2026-11-24, item 21, O24-21): the site as a visitor of the chosen level sees it, inside the live «Доступ» of the editor.
// The content is the editor's own draft cut by the server's redaction (lib/level-preview.ts); nothing is fetched, no session changes,
// nothing is stored. The visitor's own components are drawn outside the live-edit provider, so no tool of editing appears.

export const levelPreviewCopy = {
  levels: "Уровень посетителя",
  level: (level: number) => `Уровень ${level}`,
  apps: "Окно сайта",
  note: "Только просмотр, с несохранёнными правками",
  back: "Вернуться к редактору",
  pick: "Выберите запись",
  charterOpen: "«Устав» открыт на этом уровне.",
  untitled: "БЕЗ НАЗВАНИЯ",
  appNames: { archive: "База вирусов", info: "Информация", guide: "Справочник", broadcasts: "Сводка", trash: "Корзина", charter: "Устав" },
} as const;

type PreviewApp = keyof typeof levelPreviewCopy.appNames;
const previewApps = Object.keys(levelPreviewCopy.appNames) as PreviewApp[];
const number = (index: number) => String(index + 1).padStart(2, "0");

/** Arrow keys move along a row of tab buttons (the pattern of a tab list). */
function moveAlong<T>(event: KeyboardEvent<HTMLDivElement>, items: readonly T[], current: T, pick: (item: T) => void, attr: string) {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const next = items[(items.indexOf(current) + step + items.length) % items.length];
  pick(next);
  event.currentTarget.querySelector<HTMLElement>(`[${attr}="${String(next)}"]`)?.focus();
}

export function LevelPreview({ draft, onBack }: { draft: PortiaContent; onBack: () => void }) {
  const [level, setLevel] = useState<(typeof PREVIEW_LEVELS)[number]>(1);
  const [app, setApp] = useState<PreviewApp>("archive");
  const content = useMemo(() => previewContentAtLevel(draft, level), [draft, level]);
  return <div className="level-preview" data-level={level}>
    <div className="level-preview-bar">
      <div className="access-live-states" role="tablist" aria-label={levelPreviewCopy.levels} onKeyDown={(event) => moveAlong(event, PREVIEW_LEVELS, level, setLevel, "data-level-choice")}>
        {PREVIEW_LEVELS.map((item) => <button key={item} type="button" role="tab" className="access-live-state" data-level-choice={item} aria-selected={item === level} tabIndex={item === level ? 0 : -1} onClick={() => setLevel(item)}>{levelPreviewCopy.level(item)}</button>)}
      </div>
      <button type="button" className="secondary-control level-preview-back" onClick={onBack}>{levelPreviewCopy.back}</button>
    </div>
    <div className="access-live-states level-preview-apps" role="tablist" aria-label={levelPreviewCopy.apps} onKeyDown={(event) => moveAlong(event, previewApps, app, setApp, "data-app-choice")}>
      {previewApps.map((item) => <button key={item} type="button" role="tab" className="access-live-state" data-app-choice={item} aria-selected={item === app} tabIndex={item === app ? 0 : -1} onClick={() => setApp(item)}>{levelPreviewCopy.appNames[item]}</button>)}
    </div>
    <p className="access-live-note">{levelPreviewCopy.note}</p>
    {/* Keyed by level and window: a new choice starts from the first record, as a fresh visit of that visitor would. */}
    {/* Owner 2026-12-14: a link to a page this level does not hold is drawn as plain words here too, as on the visitor's desktop. */}
    <RichLinkPresentContext.Provider value={(target) => linkTargetPresent(content, target)}>
    <div className="level-preview-surface" role="tabpanel" data-preview-app={app} key={`${level}:${app}`}>
      {app === "archive" && <ArchivePreview content={content} level={level} />}
      {app === "info" && <InfoPreview content={content} />}
      {app === "guide" && <GuidePreview content={content} />}
      {app === "broadcasts" && <BroadcastsPreview content={content} />}
      {app === "trash" && <TrashPreview content={content} level={level} />}
      {app === "charter" && (content.redaction?.apps.charter ? <RedactedPlaceholder variant="block" level={content.redaction.apps.charter.requiredLevel} /> : <p className="access-live-note level-preview-charter">{levelPreviewCopy.charterOpen}</p>)}
    </div>
    </RichLinkPresentContext.Provider>
  </div>;
}

function ArchivePreview({ content, level }: { content: PortiaContent; level: number }) {
  // Owner 2026-11-29: the visitor's «Вирусы · Патогены · Комбинации», each with the slots the server would send at this level.
  const [section, setSection] = useState<ArchiveSection>("viruses");
  const [combination, setCombination] = useState("");
  return <>
    <ArchiveSectionTabs value={section} onChange={setSection} />
    {section === "combinations"
      ? <CombinationsBrowser combinations={content.combinations ?? []} records={content.viruses} placeholders={content.redaction?.combinations} picked={combination} onPick={setCombination} />
      : <VirusSectionPreview key={section} content={content} level={level} section={section} />}
  </>;
}

function VirusSectionPreview({ content, level, section }: { content: PortiaContent; level: number; section: Exclude<ArchiveSection, "combinations"> }) {
  const [picked, setPicked] = useState("");
  const [openLog, setOpenLog] = useState<string | null>(null);
  const records = sectionViruses(content.viruses, section);
  const rows = mergePlaceholders(records, sectionPlaceholders(content.redaction, section));
  const virus = records.find((item) => item.id === picked) ?? records[0] ?? null;
  // Owner 2026-11-29 (round 2): the words of the section (a pathogen is not a virus), the same as the visitor's window.
  const words = archiveWords[section];
  return <div className="archive-grid">
    <aside className="archive-browser" aria-label={words.list}>
      <div className="browser-heading"><div><h1>{words.title}</h1></div><span className="record-count">{String(rows.length).padStart(2, "0")}</span></div>
      <div className="browser-labels" aria-hidden="true"><span>{words.labels[0]}</span><span>{words.labels[1]}</span></div>
      <div className="virus-list" role={rows.length ? "listbox" : undefined} aria-label={rows.length ? words.records : undefined}>
        {!rows.length && <div className="list-empty">{words.empty.heading}</div>}
        {rows.map((row) => {
          if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="row" level={row.requiredLevel} index={number(row.position)} listItem />;
          const item = row.item;
          return <button key={item.id} type="button" role="option" aria-selected={item.id === virus?.id} className={`virus-row${item.id === virus?.id ? " active" : ""}`} onClick={() => { setPicked(item.id); setOpenLog(null); }}>
            <span className="row-index">{number(row.position)}</span>
            <span className="row-main"><strong>{item.name}</strong><small>{item.code}</small><RowBadges virus={item} /></span>
            <span className="row-status">{item.status}</span>
          </button>;
        })}
      </div>
    </aside>
    <article className="record-view">
      {!rows.length ? <ArchiveEmpty section={section} state="empty" />
        : !virus ? <ArchiveEmpty section={section} state="noOpen" />
        : openLog ? <ScientistDocument key={openLog} virus={virus} logId={openLog} viewerLevel={level} onBack={() => setOpenLog(null)} />
        : <VirusRecord virus={virus} formattedText={content.formattedText} viewerLevel={level} onOpenLog={setOpenLog} />}
    </article>
  </div>;
}

function InfoPreview({ content }: { content: PortiaContent }) {
  const [picked, setPicked] = useState("");
  const sections = content.infoSections;
  const entry = findInfo(sections, picked) ?? (sections[0] ? { section: sections[0], subsection: null } : null);
  const rows = mergePlaceholders(sections, content.redaction?.infoSections);
  if (!rows.length) return <div className="empty-state"><strong>{emptyCopy.info.heading}</strong><span>{emptyCopy.info.body}</span></div>;
  return <div className="info-library">
    <nav className="info-index" aria-label="Разделы информации">{rows.map((row) => {
      if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="index" level={row.requiredLevel} index={number(row.position)} />;
      const section = row.item;
      const subRows = mergePlaceholders(section.subsections, content.redaction?.infoSubsections?.[section.id]);
      const open = section.id === entry?.section.id;
      return <div key={section.id}>
        <div className="info-section-row">
          <button type="button" className={open && !entry?.subsection ? "active" : ""} onClick={() => setPicked(section.id)}><small>{number(row.position)}</small><span>{section.title}</span></button>
          {subRows.length ? <span className="info-sub-toggle" aria-hidden="true"><em className="info-sub-marker">{open ? "▾" : "▸"} {subRows.length}</em></span> : null}
        </div>
        {open && subRows.length ? <div className="info-subsections">{subRows.map((subRow) => {
          if (subRow.kind === "redacted") return <RedactedPlaceholder key={subRow.slot} variant="index" level={subRow.requiredLevel} index={`${number(row.position)}.${subRow.position + 1}`} />;
          const sub = subRow.item;
          return <button key={sub.id} type="button" className={sub.id === entry?.subsection?.id ? "active" : ""} title={sub.title || levelPreviewCopy.untitled} onClick={() => setPicked(sub.id)}><small>{number(row.position)}.{subRow.position + 1}</small><span>{sub.title || levelPreviewCopy.untitled}</span></button>;
        })}</div> : null}
      </div>;
    })}</nav>
    <article className="info-document">
      {entry ? <InfoArticle key={entry.subsection?.id ?? entry.section.id} section={entry.section} subsection={entry.subsection} formattedText={content.formattedText} phone={false} next={null} onNext={() => undefined} />
        : <div className="empty-state"><strong>{levelCopy.sectionsNoOpen.heading}</strong><span>{levelCopy.sectionsNoOpen.body}</span></div>}
    </article>
  </div>;
}

function GuidePreview({ content }: { content: PortiaContent }) {
  const [openCardId, setOpenCardId] = useState("");
  return <GuideApp sections={content.guideSections} formattedText={content.formattedText} openCardId={openCardId} onOpenCard={setOpenCardId} placeholders={{ sections: content.redaction?.guideSections ?? [], cards: content.redaction?.guideCards ?? {} }} />;
}

function BroadcastsPreview({ content }: { content: PortiaContent }) {
  const [today] = useState(() => localDateKey(new Date()));
  const [tab, setTab] = useState<BroadcastTab>("news");
  const items = broadcastFeed(content.broadcasts, tab, today);
  return <div className="broadcasts-app">
    <BroadcastsHeader />
    <div className="editor-tabs broadcast-tabs">
      {broadcastTabs.map(([id, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} aria-pressed={tab === id} onClick={() => setTab(id)}>{label} {broadcastFeed(content.broadcasts, id, today).length}</button>)}
    </div>
    <div className="broadcast-grid">
      {items.map((item) => <BroadcastCard key={item.id} item={item} today={today} formattedText={content.formattedText} />)}
      {!items.length && <div className="broadcast-empty empty-state"><strong>{emptyCopy[tab].heading}</strong><span>{emptyCopy[tab].body}</span></div>}
    </div>
  </div>;
}

function TrashPreview({ content, level }: { content: PortiaContent; level: number }) {
  const [picked, setPicked] = useState<string | null>(null);
  const recycled = content.recycledViruses ?? [];
  // The visitor's order of the bin: the stored order first, then any file or virus the order does not name yet (as the site builds it).
  const keys = [...content.recycleFiles.map((file) => `file:${file.id}`), ...recycled.map((virus) => `virus:${virus.id}`)];
  const order = [...new Set([...(content.recycleOrder ?? []).filter((key) => keys.includes(key)), ...keys])];
  const rows = mergePlaceholders(order, content.redaction?.recycle);
  const entryOf = (key: string): TrashEntry | null => {
    const id = key.slice(key.indexOf(":") + 1);
    if (key.startsWith("virus:")) { const virus = recycled.find((item) => item.id === id); return virus ? { type: "virus", virus } : null; }
    const file = content.recycleFiles.find((item) => item.id === id);
    return file ? { type: "file", file } : null;
  };
  const open = picked ? entryOf(picked) : null;
  return <div className={`trash-app${open ? " is-viewing" : ""}`}>
    <TrashHeader />
    <div className="trash-layout">
      <div className="trash-files">
        <TrashListHead />
        {rows.map((row) => {
          if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="row" level={row.requiredLevel} index={number(row.position)} />;
          const entry = entryOf(row.item);
          return entry ? <TrashFileRow key={row.item} entry={entry} active={picked === row.item} onOpen={() => setPicked(row.item)} /> : null;
        })}
        {!rows.length && <div className="editor-empty empty-state"><strong>{emptyCopy.trash.heading}</strong><span>{emptyCopy.trash.body}</span></div>}
      </div>
      {open && <TrashViewer key={picked} entry={open} formattedText={content.formattedText} viruses={[...content.viruses, ...recycled]} viewerLevel={level} onClose={() => setPicked(null)} />}
    </div>
  </div>;
}
