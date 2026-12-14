"use client";

import { VirusCalcPanel, calcNumberText, calcParamLabels, calcParams, calcSpanText } from "@/components/portia-virus-calc-panel";
import { createContext, useContext, useState, type ReactNode } from "react";
import { classificationOptions, mutationKindLabels, portiaTextKey, type Mutation, type PortiaContent, type RichTextDocument, type Virus } from "@/lib/portia-content";
import { classificationIconFor, PortiaIcon } from "@/components/portia-icons";
import { useLiveEdit, type LiveEditApi, type LiveVirusField } from "@/components/portia-live-edit";
import { splitEmbeddedMedia } from "@/lib/rich-text-media";
import { parseRichLink, type RichLinkTarget } from "@/lib/rich-link";
import { shownTransmissionRoutes, transmissionDescription } from "@/lib/transmission-routes";

/**
 * The virus card of the archive (header, classification, sections 01-05, footer), drawn once for two places: the public dossier
 * (`VirusRecord` in portia-desktop-dossier.tsx) and the preview of the template builder (D-55). It imports nothing from the desktop,
 * the editor, the network or storage; pictures arrive through the `media` property, so the card itself never loads one.
 */

export function classificationLevel(key: keyof Virus["classification"], value: string) {
  const options = classificationOptions[key] as readonly { value: string; level?: number }[];
  return options.find((option) => option.value === value)?.level;
}

// An inline image that fails to load is replaced by a short Russian note instead of the browser's broken-image icon (D-07).
function EmbeddedImage({ src, eager = false }: { src: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="embedded-rich-media-unavailable">Изображение недоступно</span>;
  return <img
    className="embedded-rich-media"
    src={src}
    alt="Анимированное изображение"
    loading={eager ? "eager" : "lazy"}
    decoding="async"
    referrerPolicy="no-referrer"
    draggable={false}
    onContextMenu={(event) => event.preventDefault()}
    onError={() => setFailed(true)}
  />;
}

function documentBackground(hex: string | undefined, opacity: number | undefined) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity ?? 1})`;
}

/**
 * Owner 2026-11-27: what a link between articles does when pressed — the desktop opens that page (in «Информация» or «Справочник»). Without a provider
 * (the editor's page) a link is drawn but does nothing. Only internal targets exist (lib/rich-link.ts); the server already dropped links to closed pages.
 */
export const RichLinkContext = createContext<((target: RichLinkTarget) => void) | null>(null);

/**
 * Owner 2026-12-14 («ссылку не должны видеть те, у кого нет доступа»): whether the page a link leads to is in the content this reader holds.
 * The server already drops a link to a closed page; this is the second lock on the page itself — a link to a page that is not there (closed,
 * removed, or a copy kept from an earlier, higher level) is drawn as its plain words, never underlined. Without a provider every link is drawn.
 */
export const RichLinkPresentContext = createContext<((target: RichLinkTarget) => boolean) | null>(null);

/**
 * `embedMedia` (default true) turns a link to a picture or GIF into the picture; with false every link stays plain text and the browser
 * loads no outside address (the template builder, T-20-87). `emptyText` (default none) is shown instead of an empty field.
 */
export function FormattedText({ text, document, className = "", trimLeadingBlankLines = false, eagerMedia = false, embedMedia = true, emptyText }: { text?: string; document?: RichTextDocument; className?: string; trimLeadingBlankLines?: boolean; eagerMedia?: boolean; embedMedia?: boolean; emptyText?: string }) {
  const openLink = useContext(RichLinkContext);
  const linkPresent = useContext(RichLinkPresentContext);
  const runs = document?.runs?.length ? document.runs : [{ text: text ?? "" }];
  const fullText = runs.map((run) => run.text).join("");
  const contentStart = trimLeadingBlankLines ? (fullText.match(/^(?:[ \t]*\r?\n)+/)?.[0].length ?? 0) : 0;
  const runRanges = runs.map((run, index) => {
    const start = runs.slice(0, index).reduce((total, item) => total + item.text.length, 0);
    return { run, start, end: start + run.text.length };
  });
  const nodes: ReactNode[] = [];

  // Owner 2026-11-24 (26.2-13, item 15): a line that starts with «• » or «N. » is a list item, drawn as a block with a hanging indent
  // (the marker stands out, wrapped lines align with the text). Its own line break is the block's edge, so it is not drawn again.
  const appendStyledText = (start: number, end: number, key: string) => {
    let lineStart = start;
    while (lineStart < end) {
      const newline = fullText.indexOf("\n", lineStart);
      const lineEnd = newline === -1 || newline >= end ? end : newline;
      const marker = /^(?:• |\d{1,3}\. )/u.exec(fullText.slice(lineStart, lineEnd));
      if (marker) {
        const item: ReactNode[] = [];
        appendStyledRange(lineStart, lineEnd, `${key}-li-${lineStart}`, item);
        nodes.push(<span key={`${key}-list-${lineStart}`} className="rich-list-item" data-list={marker[0].startsWith("•") ? "bullet" : "number"}>{item}</span>);
        lineStart = lineEnd < end ? lineEnd + 1 : end;
      } else {
        const next = lineEnd < end ? lineEnd + 1 : end;
        appendStyledRange(lineStart, next, `${key}-${lineStart}`, nodes);
        lineStart = next;
      }
    }
  };

  const appendStyledRange = (start: number, end: number, key: string, into: ReactNode[]) => {
    runRanges.forEach(({ run, start: runStart, end: runEnd }, runIndex) => {
      const from = Math.max(start, runStart);
      const to = Math.min(end, runEnd);
      if (from >= to) return;
      const styled = <span key={`${key}-${runIndex}-${from}`} style={{
        color: run.style?.color,
        fontSize: run.style?.fontSize ? `${run.style.fontSize}px` : undefined,
        fontWeight: run.style?.fontWeight,
        backgroundColor: documentBackground(run.style?.backgroundColor, run.style?.backgroundOpacity),
      }}>{fullText.slice(from, to)}</span>;
      const link = parseRichLink(run.style?.link);
      if (!link || (linkPresent && !linkPresent(link))) { into.push(styled); return; }
      into.push(openLink
        ? <a key={`${key}-${runIndex}-${from}-link`} className="rich-link" href={`#${link.kind}:${link.id}`} onClick={(event) => { event.preventDefault(); openLink(link); }}>{styled}</a>
        : <span key={`${key}-${runIndex}-${from}-link`} className="rich-link">{styled}</span>);
    });
  };

  if (emptyText !== undefined && fullText.trim() === "") {
    return <span className={`formatted-content${className ? ` ${className}` : ""}`}><em className="formatted-empty">{emptyText}</em></span>;
  }

  const segments = embedMedia ? splitEmbeddedMedia(fullText) : [{ kind: "text" as const, start: 0, end: fullText.length }];
  segments.forEach((segment, index) => {
    if (segment.kind === "text") appendStyledText(Math.max(segment.start, contentStart), segment.end, `text-${index}`);
    else nodes.push(<EmbeddedImage key={`media-${index}-${segment.start}`} src={segment.url} eager={eagerMedia} />);
  });

  return <span className={`formatted-content${className ? ` ${className}` : ""}`}>{nodes}</span>;
}

/**
 * LIVE-05 (26.1-10): only the pictures and GIFs a text links to, drawn by the same EmbeddedImage as FormattedText, with no text.
 * The live editor shows it under the field being edited, so a GIF keeps playing while its link is typed. Nothing when the text links to no picture.
 */
export function EmbeddedMediaStrip({ text, eager = false }: { text: string; eager?: boolean }) {
  const media = splitEmbeddedMedia(text).flatMap((segment) => (segment.kind === "media" ? [segment] : []));
  if (!media.length) return null;
  return <div className="embedded-media-strip">{media.map((segment) => <EmbeddedImage key={`media-${segment.start}`} src={segment.url} eager={eager} />)}</div>;
}

export function DossierSection({ index, title, children }: { index: string; title: string; children: ReactNode }) {
  return <section className="dossier-section"><div className="section-kicker"><span>{index}</span>{title}</div>{children}</section>;
}

/** What the card asks its owner to draw for a picture place: the photo after infection or the screenshot of one mutation. */
export type VirusCardSlot =
  | { kind: "infected"; alt: string; label: string; recordId: string; priority: "hero" }
  | { kind: "mutation"; index: number; alt: string; label: string; recordId: string; priority: "lazy" };

export type VirusCardBodyProps = {
  virus: Virus;
  formattedText: PortiaContent["formattedText"];
  /** Draws one picture place. The card has no picture source of its own. */
  media: (slot: VirusCardSlot) => ReactNode;
  /** false keeps links to pictures in the text as plain text. */
  embedMedia?: boolean;
  /** Shown in place of an empty field, an empty classification value and the absence of mutations. */
  emptyText?: string;
  /** Owner 2026-11-22: the template shows each route as its name and icon only, nothing to press. */
  staticRoutes?: boolean;
  /** A node after section 05 and before the footer (the public card puts the scientist records there). */
  after?: ReactNode;
  /** The two lines of the footer. */
  footer: readonly [ReactNode, ReactNode];
};

/** Owner 2026-12-02 (round 10): when a variation appears, in one line; empty when nothing of it is known. */
export function mutationTriggerText(mutation: Mutation): string {
  const trigger = mutation.trigger;
  if (!trigger) return "";
  const parts = [trigger.chance !== null ? `шанс ${trigger.chance} %` : "", trigger.note];
  const line = parts.filter(Boolean).join(" · ");
  return line ? `Появляется: ${line}` : "";
}

// OWN-03 (owner 2026-11-20): a virus has several routes of transmission. Each is a line with its own icon; a press opens the owner's text for it.
// Closed by default, so the captured card of the template file has no open description. A value the table does not know is plain text without an icon.
function TransmissionCell({ value, still = false }: { value: string; still?: boolean }) {
  // Owner 2026-12-02: «Неизвестно» is retired, but the cell «Способ распространения» stands in every card — with nothing chosen it says «Не указан»,
  // as the editor's own field does.
  const routes = shownTransmissionRoutes(value);
  const [open, setOpen] = useState<string | null>(null);
  // Owner 2026-11-22: in the template (preview and file) a route is its icon and name, not a button.
  if (!routes.length) return <strong className="route-list"><em className="formatted-empty">Не указан</em></strong>;
  if (still) return <strong className="route-list">
    {routes.map((name) => {
      const icon = classificationIconFor(name);
      return <span className="route-item is-still" key={name}>{icon && <PortiaIcon name={icon} className="class-badge" />}{name}</span>;
    })}
  </strong>;
  const description = open !== null && routes.includes(open) ? transmissionDescription(open) : undefined;
  return <>
    <strong className="route-list">
      {routes.map((name) => {
        const icon = classificationIconFor(name);
        return <button type="button" className="route-item" key={name} aria-expanded={open === name && description !== undefined} onClick={() => setOpen(open === name ? null : name)} onKeyDown={(event) => { if (event.key === "Escape") setOpen(null); }}>
          {icon && <PortiaIcon name={icon} className="class-badge" />}{name}
        </button>;
      })}
    </strong>
    {description !== undefined && <p className="route-description">{description}</p>}
  </>;
}

/**
 * LIVE-04 (26.1-12): the live tools of a virus card - the live mode of the archive, or of the recycle bin for a virus that lies in it.
 * Null for a visitor and for the template (no provider), and the card then draws exactly its old markup.
 */
export function useLiveVirus(): LiveEditApi | null {
  const archive = useLiveEdit("viruses");
  const bin = useLiveEdit("recycle");
  return archive ?? bin;
}

export function VirusCardBody({ virus, formattedText, media, embedMedia = true, emptyText, staticRoutes = false, after, footer }: VirusCardBodyProps) {
  const live = useLiveVirus();
  // LIVE-05: at rest the live text is the visitor's FormattedText (a GIF plays), pressed it is the editor's field with the strip of its GIFs.
  const liveRich = (live: LiveEditApi, field: LiveVirusField, text: string, className?: string) => live.rich({ kind: "virus-text", virusId: virus.id, field }, { text, document: formattedText[portiaTextKey.virus(virus.id, field)], className });
  const classification = [
    ["danger", "Общий уровень опасности", virus.classification.danger, "danger"], ["spread", "Распространение", virus.classification.spread, "spread"], ["escapeRisk", "Угроза и риск побега", virus.classification.escapeRisk, "escape"],
    ["transmission", "Способ распространения", virus.classification.transmission, "transmission"], ["mind", "Разум", virus.classification.mind, "mind"], ["appearance", "Вид / внешность", virus.classification.appearance, "appearance"], ["behavior", "Поведение", virus.classification.behavior, "behavior"],
  ] as const;
  const plain = (value: string): ReactNode => (emptyText !== undefined && value.trim() === "" ? <em className="formatted-empty">{emptyText}</em> : value);
  const text = { embedMedia, emptyText };
  // Owner 2026-11-29 (round 2): a pathogen is not a virus (a microorganism of the pathogen machine), its card says so.
  const pathogen = virus.kind === "pathogen";
  // Owner 2026-11-29 (round 3): «Получен из» — the viruses a pathogen is made from, under its classification (chips; the editor adds and takes out).
  const derived = pathogen && (live?.derivedFrom || virus.derivedFrom?.length)
    ? <div className="derived-from"><span className="derived-from-label">ПОЛУЧЕН ИЗ</span>{live?.derivedFrom ? live.derivedFrom(virus) : <ul className="derived-chips">{virus.derivedFrom!.map((name) => <li key={name} className="derived-chip">{name}</li>)}</ul>}</div>
    : null;
  const infectedPicture = media({ kind: "infected", alt: `Субъект после заражения ${pathogen ? "патогеном" : "вирусом"} ${virus.name}`, label: "Фото после заражения", recordId: `${virus.id}:infected`, priority: "hero" });
  // Owner 2026-12-02 (round 8): the three words of PPU, each handed to the number it belongs to.
  const ppuNote = (field: "ppu-health" | "ppu-speed" | "ppu-abilities", value: string) => (live ? liveRich(live, field, value) : <FormattedText text={value} document={formattedText[portiaTextKey.virus(virus.id, field)]} {...text} />);
  const ppuNotes = { hp: ppuNote("ppu-health", virus.ppu.health), speed: ppuNote("ppu-speed", virus.ppu.speed), abilities: ppuNote("ppu-abilities", virus.ppu.abilities) };
  return <div className="record-body content-fade">
    <header className="record-header"><div><span className="record-code">{live ? live.text({ kind: "virus-code", virusId: virus.id }, virus.code) : plain(virus.code)}</span><h2>{live ? live.text({ kind: "virus-name", virusId: virus.id }, virus.name) : plain(virus.name)}</h2></div>{live ? live.recordTools(virus, <div className="record-status"><span />{live.text({ kind: "virus-status", virusId: virus.id }, virus.status)}</div>) : <div className="record-status"><span />{plain(virus.status)}</div>}</header>
    <div className="record-document">
      <section className="record-hero">{live ? live.image({ kind: "virus-infected", virusId: virus.id }, { value: virus.infectedImage, framing: virus.infectedImageFraming, children: infectedPicture }) : infectedPicture}<div className="classification-panel"><div className="section-kicker"><span>01</span>КЛАССИФИКАЦИЯ</div><div className="classification-grid">{classification.map(([key, label, value, tone]) => { const level = classificationLevel(key, value); const badge = classificationIconFor(value); if (key === "transmission") return <div className={`class-cell ${tone}`} key={label}><span>{label}</span>{live ? <strong>{live.choice({ kind: "virus-class", virusId: virus.id, axis: "transmission" }, value, { label })}</strong> : <TransmissionCell value={value} still={staticRoutes} />}</div>; return <div className={`class-cell ${tone}${level ? ` level-${level}` : ""}`} key={label}><span>{label}</span><strong>{badge && <PortiaIcon name={badge} className="class-badge" />}{live ? live.choice({ kind: "virus-class", virusId: virus.id, axis: key }, value, { label }) : plain(value)}</strong>{level && <small>УРОВЕНЬ {level}</small>}</div>; })}</div>{derived}</div></section>
      <DossierSection index="02" title="ВНЕШНИЕ ХАРАКТЕРИСТИКИ">{live ? liveRich(live, "external", virus.external, "lead-copy") : <FormattedText className="lead-copy" text={virus.external} document={formattedText[portiaTextKey.virus(virus.id, "external")]} {...text} />}</DossierSection>
      {/* Owner 2026-12-02 (round 8): one block. The words of PPU stand under the numbers they describe, inside «ХАРАКТЕРИСТИКИ»; there is no grid of
          words of its own any more, and nothing is written in two places. */}
      <DossierSection index="03" title="ХАРАКТЕРИСТИКИ">{live?.calc ? live.calc(virus, ppuNotes) : <VirusCalcPanel calc={virus.calc} notes={ppuNotes} />}</DossierSection>
      {/* Owner 2026-12-02 (round 11): «ФИЗИОЛОГИЯ» is now «ОПИСАНИЕ» (what the virus is), and «ПОСЛЕДСТВИЯ ЗАРАЖЕНИЯ» (what becomes of the
          carrier) is a block of its own. The stored names are untouched, so nothing already written moved anywhere. */}
      <DossierSection index="04" title="ОПИСАНИЕ">{live ? liveRich(live, "physiology", virus.physiology, "lead-copy") : <FormattedText className="lead-copy" text={virus.physiology} document={formattedText[portiaTextKey.virus(virus.id, "physiology")]} {...text} />}</DossierSection>
      <DossierSection index="05" title="ПОСЛЕДСТВИЯ ЗАРАЖЕНИЯ">{live ? liveRich(live, "aftermath", virus.aftermath ?? "", "lead-copy") : <FormattedText className="lead-copy" text={virus.aftermath ?? ""} document={formattedText[portiaTextKey.virus(virus.id, "aftermath")]} {...text} />}</DossierSection>
      <DossierSection index="06" title={pathogen ? "МУТАЦИИ ПАТОГЕНА" : "МУТАЦИИ ВИРУСА"}><div className="mutation-grid">{virus.mutations.length === 0 && emptyText !== undefined && <p className="formatted-empty">{emptyText}</p>}{virus.mutations.map((mutation, index) => {
        const picture = media({ kind: "mutation", index, alt: mutation.name, label: "Скриншот мутации", recordId: `${virus.id}:mutation:${index}`, priority: "lazy" });
        // A name typed in place must not remount the card (the key of a visitor's card holds the name), so the live card is keyed by its position.
        // Owner 2026-11-27 (batch 13): in the editor a mutation is a row of its virus's order, held to move like the other lists.
        const order = live ? live.order({ kind: "mutations", virusId: virus.id }, index, mutation.name) : null;
        return <MutationCard key={live ? index : `${mutation.name}-${index}`} mutation={mutation} index={index} order={order} live={live} picture={picture} virus={virus} plain={plain} text={text} formattedText={formattedText} />;
      })}</div></DossierSection>
      {after}
      {live && live.addBar({ kind: "virus", virusId: virus.id })}
      <footer className="record-footer"><span>{footer[0]}</span><span>{footer[1]}</span></footer>
    </div>
  </div>;
}

/**
 * Owner 2026-12-02 (round 11, «мутации… сейчас сделана очень плохо, ведь пытается всё вместить воедино»): a variation shows its name, its danger and
 * one line of numbers; the description, when it appears and its own data open on a press and close again. Closed by default, so a dossier of eight
 * variations is a list, not a wall.
 */
function MutationCard({ mutation, index, order, live, picture, virus, plain, text, formattedText }: {
  mutation: Mutation;
  index: number;
  order: { rowProps?: Record<string, unknown>; handle?: ReactNode } | null;
  live: LiveEditApi | null;
  picture: ReactNode;
  virus: Virus;
  plain: (value: string) => ReactNode;
  text: { embedMedia?: boolean; emptyText?: string };
  formattedText: Record<string, RichTextDocument | undefined>;
}) {
  const [open, setOpen] = useState(false);
  const summary = mutationSummary(mutation);
  // Owner 2026-12-02 (round 14): in the editor the description travels with the numbers — the form puts it under the row while the window of
  // «Данные для расчёта» is shut and inside the window while it stands open, so it is written in one place and never mounted twice.
  const description = live
    ? live.rich({ kind: "mutation-description", virusId: virus.id, index }, { text: mutation.description, document: formattedText[portiaTextKey.mutation(virus.id, index)] })
    : <FormattedText text={mutation.description} document={formattedText[portiaTextKey.mutation(virus.id, index)]} {...text} />;
  const body = <>
    {!live?.mutationCalc && description}
    {!live && mutationTriggerText(mutation) && <p className="mutation-trigger">{mutationTriggerText(mutation)}</p>}
    {live?.mutationCalc ? live.mutationCalc(virus, index, description) : <VirusCalcPanel calc={mutation.calc} />}
  </>;
  return <section className={`mutation-card${open ? " is-open" : ""}`} {...order?.rowProps}>
    {order?.handle}
    <div className="mutation-index">M-{String(index + 1).padStart(2, "0")}</div>
    {live ? live.image({ kind: "mutation-image", virusId: virus.id, index }, { value: mutation.image, framing: mutation.imageFraming, children: picture }) : picture}
    <div className="mutation-copy">
      <h4>
        {live ? live.text({ kind: "mutation-name", virusId: virus.id, index }, mutation.name) : plain(mutation.name)}
        {!live && mutation.kind === "spawn" && <span className="mutation-kind">{mutationKindLabels.spawn}</span>}
        {!live && !!mutationMarksOf(mutation).length && <span className="mutation-danger">
          {mutationMarksOf(mutation).map((name) => { const icon = classificationIconFor(name); return <span key={name} className="mutation-mark is-still" title={name}>{icon && <PortiaIcon name={icon} aria-hidden="true" />}<span className="mutation-mark-name">{name}</span></span>; })}
        </span>}
      </h4>
      <button type="button" className="mutation-toggle" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <span className="mutation-summary">{summary}</span>
        <span className="mutation-toggle-mark" aria-hidden="true">{open ? "СВЕРНУТЬ ▴" : "ПОДРОБНЕЕ ▾"}</span>
      </button>
      {open && <div className="mutation-body">{body}</div>}
    </div>
    {live && live.remove({ kind: "mutation", virusId: virus.id, index }, mutation.name)}
  </section>;
}

/** The marks of a variation, with the danger of a record written before round 16 read as the first of them. */
export const mutationMarksOf = (mutation: Mutation): string[] => (mutation.marks?.length ? mutation.marks : mutation.danger ? [mutation.danger] : []);

/** One line a closed variation shows: its numbers, how many abilities it has, when it appears — enough to tell it from its neighbours. */
export function mutationSummary(mutation: Mutation): string {
  const calc = mutation.calc;
  const parts: string[] = [];
  if (calc) for (const param of calcParams) if (calc.stats[param].length) parts.push(`${calcParamLabels[param]} ${calcSpanText(calc.stats[param])}`);
  if (calc?.abilities.length) parts.push(`способностей ${calc.abilities.length}`);
  if (mutation.trigger?.chance !== null && mutation.trigger?.chance !== undefined) parts.push(`шанс ${mutation.trigger.chance} %`);
  // Owner 2026-12-02 (round 12, «показывается нет данных, хотя она появляется»): with no numbers the line is the start of the description.
  if (!parts.length) {
    const text = mutation.description.replace(/\s+/g, " ").trim();
    return text ? (text.length > 120 ? `${text.slice(0, 119)}…` : text) : "нет данных";
  }
  return parts.join(" · ");
}
