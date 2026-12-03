"use client";

import { Fragment, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { DossierSection } from "@/components/portia-virus-card";
import { MediaBlock } from "@/components/portia-desktop-dossier";
import { RedactedPlaceholder } from "@/components/portia-redacted";
import { mergePlaceholders } from "@/lib/level-placeholders";
import { MAX_CARD_ENTRIES, MAX_CARD_TOTAL, MAX_COMBINATION_CARDS, type CombinationEntry, type CombinationPhrases, type RedactedSlot, type VirusCombination } from "@/lib/portia-content";
import { normalizeSearch } from "@/lib/search-index";
import { PortiaIllustration } from "@/components/portia-icons";
import type { Virus } from "@/lib/portia-content";
import { virusNameKey } from "@/lib/virus-catalog";
import { CALC_PARAMS, CALC_RESETS, calcParamLabels, calcParamUnits, calcResetLabels, numberText, spanText, type VirusCalc } from "@/lib/virus-calc";
import { calculateCombination, calcVerdictLabels } from "@/lib/combination-calc";
import { combinationEntryLabel, addCardEntry, addCombinationCard, cardRoom, cardTotal, ARCHIVE_SECTIONS, archiveSectionLabels, archiveWords, combinationNames, combinationSequenceLine, combinationSlots, filledCardCount, moveCardEntry, phraseChoices, removeCardEntry, setCardEntry, virusSourceLabels, type ArchiveSection, type CombinationChoice, type PhraseSide, type VirusSource } from "@/lib/virus-combinations";

// Owner 2026-11-29: «База вирусов» — the sections «Вирусы · Патогены · Комбинации» as the one tab style of a window, and the visitor's view of
// «Комбинации» (a list beside the record: the sequence of five places, the photo of the result, the pros and the cons). The editor draws the same
// view with `edit` (the editor's seam hands the ways to change the draft and draws its own tools); without it nothing here can change anything.

export const combinationCopy = {
  sections: "Разделы базы вирусов",
  code: (count: number) => `КОМБИНАЦИЯ · КАРТ ${count}`,
  sequence: "ПОСЛЕДОВАТЕЛЬНОСТЬ",
  result: "РЕЗУЛЬТАТ",
  resultLabel: "Результат комбинации",
  pros: "ПЛЮСЫ",
  cons: "МИНУСЫ",
  notes: "ЗАМЕТКИ",
  noPros: "Плюсы не указаны",
  noCons: "Минусы не указаны",
  emptySlot: "ПУСТО",
  /** Owner 2026-11-29 (round 2): every place of the sequence is named «КАРТА 0N», an empty one says «ПУСТО». */
  slot: (number: string) => `КАРТА ${number}`,
  withheld: "ЗАСЕКРЕЧЕНО",
  footer: "PORTIA / BIOWEAPON COMBINATIONS",
  // the editor's words
  name: "Название комбинации",
  notesLabel: "Заметки",
  notesPlaceholder: "Нажмите, чтобы написать",
  virusPick: "Выбрать вирус",
  /** Owner 2026-11-29 (round 3): a card holds several viruses and pathogens, each with its count. */
  entryAdd: "+ ВИРУС",
  entryAddLabel: (number: string) => `Добавить вирус или патоген в карту ${number}`,
  entryRemove: "Убрать из карты",
  entryUp: "Выше в карте",
  entryDown: "Ниже в карте",
  entries: (number: string) => `Карта ${number}: вирусы и патогены`,
  virusNone: "Вирус не выбран",
  virusSearch: "Поиск вируса",
  virusNoMatch: "Нет такого вируса",
  count: "Количество",
  /** Owner 2026-11-29 (round 4): five viruses and pathogens in a card at most, the counts summed. */
  fill: (total: number) => `В карте ${total} из ${MAX_CARD_TOTAL}`,
  cardAdd: "+ КАРТА",
  /** Owner 2026-12-02 (rounds 9 and 11): what a card takes away from the next one — kept on the card, shown under the row, never inside the card. */
  resetsFrom: (from: string, to: string) => `Карта ${from} → карта ${to}: сбрасывает`,
  resetsNone: "ничего",
  cardAddLabel: "Добавить карту в конец последовательности",
  cardRemove: "Убрать карту",
  phraseAdd: { pros: "Новый плюс", cons: "Новый минус" } satisfies Record<PhraseSide, string>,
  phraseAddLabel: { pros: "Новая фраза плюса", cons: "Новая фраза минуса" } satisfies Record<PhraseSide, string>,
  phrasePick: { pros: "Плюсы комбинации", cons: "Минусы комбинации" } satisfies Record<PhraseSide, string>,
  phraseRemove: "Убрать",
} as const;

/** «Вирусы · Патогены · Комбинации»: the one tab style inside a window (words, a 2px underline under the open one). */
export function ArchiveSectionTabs({ value, onChange }: { value: ArchiveSection; onChange: (section: ArchiveSection) => void }) {
  return <nav className="editor-tabs archive-sections" aria-label={combinationCopy.sections}>
    {ARCHIVE_SECTIONS.map((section) => <button key={section} type="button" className={value === section ? "active" : ""} aria-current={value === section ? "true" : undefined} onClick={() => onChange(section)}>{archiveSectionLabels[section]}</button>)}
  </nav>;
}

/**
 * Owner 2026-11-29 (round 2): one empty state for the three sections (the visitor's window, the editor, «Сайт глазами уровня»): the microscope and the
 * words of the section — nothing in it at all, only closed records for this viewer, or records and none picked.
 */
export function ArchiveEmpty({ section, state }: { section: ArchiveSection; state: "empty" | "noOpen" | "pick" }) {
  const words = archiveWords[section];
  const text = state === "pick" ? { heading: words.pick, body: "" } : words[state];
  return <div className="record-empty empty-state"><PortiaIllustration name="microscopeGuide" /><strong>{text.heading}</strong>{text.body && <span>{text.body}</span>}</div>;
}

/** What the editor hands the view so it edits the draft in place. */
export type CombinationEdit = {
  /** The names an entry of a card may pick, each with its source (lib/virus-catalog.ts and «База вирусов»). */
  choices: readonly CombinationChoice[];
  /** The shared catalog of the phrases of pros and cons. */
  catalog: CombinationPhrases;
  /** One change of one combination of the draft (one undo step). */
  change: (id: string, update: (combination: VirusCombination) => void) => void;
  /** A new phrase into the catalog, picked for the combination. */
  addPhrase: (id: string, side: PhraseSide, text: string) => void;
  /** A text in place (the name, the notes). */
  text: (props: { value: string; label: string; onCommit: (text: string) => void; className?: string; multiline?: boolean; placeholder?: string }) => ReactNode;
  /** The photo of the result with the editor's photo control around it. */
  image: (combination: VirusCombination, picture: ReactNode) => ReactNode;
  /** The tools of the record's header (the remove button with its question). */
  tools: (combination: VirusCombination) => ReactNode;
  /** Owner 2026-11-29 (round 2): the grip of a card of the sequence (the editor's shared drag handle); it moves the card inside its combination. */
  cardHandle?: (combination: VirusCombination, index: number, label: string) => ReactNode;
  /** A row of the list held to reorder (the editor's handle around the visitor's row). */
  row?: (index: number, title: string, row: ReactNode, searching: boolean) => ReactNode;
};

const two = (value: number) => String(value).padStart(2, "0");

export function CombinationsBrowser({ combinations, placeholders, picked, onPick, edit, hitId, detailTop, loading, record, footer, records }: {
  combinations: readonly VirusCombination[];
  /** Owner 2026-11-29 (round 4): the records of «База вирусов» the viewer has (their «Данные для расчёта»), so a card shows the numbers of its entries. */
  records?: readonly Virus[];
  placeholders?: readonly RedactedSlot[];
  picked: string;
  onPick: (id: string) => void;
  edit?: CombinationEdit;
  /** A record a search named (it carries the highlight). */
  hitId?: string;
  /** Drawn above the record (the phone's way back to the list in the editor). */
  detailTop?: ReactNode;
  /** The skeletons while the content loads. */
  loading?: { list: ReactNode; record: ReactNode };
  /** Owner 2026-11-29 (round 2): drawn in place of the record (the editor's catalog of virus names). */
  record?: ReactNode;
  /** Owner 2026-11-29 (round 2): the foot of the list, as under the viruses (the visitor's «СИНХРОНИЗИРОВАНО · РЕВИЗИЯ»). */
  footer?: ReactNode;
}) {
  const words = archiveWords.combinations;
  const [query, setQuery] = useState("");
  const needle = normalizeSearch(query.trim());
  const searching = needle !== "";
  const matches = (combination: VirusCombination) => normalizeSearch(`${combination.name} ${combinationNames(combination).join(" ")}`).includes(needle);
  const filtered = searching ? combinations.filter(matches) : [...combinations];
  // Closed records stand where they were (the server's slots); a search drops them, they have no name.
  const rows = searching ? mergePlaceholders(filtered, undefined) : mergePlaceholders(combinations, placeholders);
  const total = combinations.length + (placeholders?.length ?? 0);
  const shown = combinations.find((item) => item.id === picked) ?? combinations[0] ?? null;
  const listbox = !loading && filtered.length > 0;
  return <div className="archive-grid combination-grid">
    <aside className="archive-browser" aria-label={words.list}>
      <div className="browser-heading"><div><h1>{words.title}</h1></div><span className="record-count">{two(total)}</span></div>
      <label className="search-box"><span aria-hidden="true">⌕</span><span className="sr-only">{words.searchLabel}</span><input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder={words.search} /></label>
      <div className="browser-labels" aria-hidden="true"><span>{words.labels[0]}</span><span>{words.labels[1]}</span></div>
      <div className="virus-list" role={listbox ? "listbox" : undefined} aria-label={listbox ? words.records : undefined}>
        {loading ? loading.list : <>
          {rows.map((row) => {
            if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="row" level={row.requiredLevel} index={two(row.position + 1)} listItem={listbox} />;
            const item = row.item;
            const hit = hitId === item.id;
            const button = <button key={item.id} type="button" role="option" aria-selected={item.id === shown?.id} className={`virus-row combination-row${item.id === shown?.id ? " active" : ""}${hit ? " search-hit" : ""}`} {...(hit ? { "data-search-hit": "true" } : {})} onClick={() => onPick(item.id)}>
              <span className="row-index">{two(row.position + 1)}</span>
              <span className="row-main"><strong>{item.name || "Без названия"}</strong><small>{filledCardCount(item) ? <SequenceLine combination={item} /> : combinationCopy.virusNone}</small></span>
              <span className="row-status">{filledCardCount(item)}</span>
            </button>;
            if (!edit?.row) return button;
            return <Fragment key={item.id}>{edit.row(combinations.indexOf(item), item.name, button, searching)}</Fragment>;
          })}
          {total === 0 && <div className="list-empty">{words.empty.heading}</div>}
          {total > 0 && searching && !filtered.length && <div className="list-empty">{words.noMatch}</div>}
        </>}
      </div>
      {footer}
    </aside>
    <article className="record-view" aria-live="polite">
      {detailTop}
      {loading ? loading.record
        : record ? record
        : shown ? <CombinationRecord key={shown.id} combination={shown} edit={edit} statsOf={statsLookup(records)} />
        : <ArchiveEmpty section="combinations" state={total ? "noOpen" : "empty"} />}
    </article>
  </div>;
}

/** Owner 2026-11-29 (round 2): the mark of where a name comes from — a dot (catalog), a square (base), a diamond (pathogen), each in its colour. */
function SourceMark({ source }: { source: VirusSource | undefined }) {
  return source ? <i className={`combo-source is-${source}`} title={virusSourceLabels[source]} aria-hidden="true" /> : null;
}

/** The legend of the marks: «каталог · база · патоген». */
function SourceLegend() {
  return <span className="combo-source-legend" aria-hidden="true">{(["catalog", "virus", "pathogen"] as const).map((source) => <span key={source}><SourceMark source={source} />{virusSourceLabels[source]}</span>)}</span>;
}

/** One entry as the visitor reads it: its mark, its name (or «███») and its count. */
function EntryText({ entry }: { entry: CombinationEntry }) {
  return <>{!entry.withheld && <SourceMark source={entry.source} />}{entry.withheld ? "███" : entry.name || "—"} ×{entry.count}</>;
}

/** The short line of the list, each name with its mark («A ×2 + B ×1 → C ×1»; an empty card is «—»). */
function SequenceLine({ combination }: { combination: Pick<VirusCombination, "cards"> }) {
  return <span className="combo-line" title={combinationSequenceLine(combination)}>{combination.cards.map((card, index) => <Fragment key={index}>{index > 0 && " → "}{card.entries.length ? card.entries.map((entry, at) => <Fragment key={at}>{at > 0 && " + "}<EntryText entry={entry} /></Fragment>) : "—"}</Fragment>)}</span>;
}

/** The data of a record by its name or code (the first record that carries it), for the numbers of a card's entry. */
export function statsLookup(records: readonly Virus[] | undefined): (name: string, mutation?: string) => VirusCalc | undefined {
  const byKey = new Map<string, VirusCalc>();
  for (const virus of records ?? []) {
    for (const key of [virusNameKey(virus.name), virusNameKey(virus.code)]) {
      if (!key) continue;
      if (virus.calc && !byKey.has(key)) byKey.set(key, virus.calc);
      // Owner 2026-12-02 (plan step 2): a variation keeps its own numbers under its own key, so a card naming it counts those and not the virus's.
      for (const mutation of virus.mutations) {
        const own = `${key}\u0000${virusNameKey(mutation.name)}`;
        if (mutation.calc && !byKey.has(own)) byKey.set(own, mutation.calc);
      }
    }
  }
  return (name, mutation) => byKey.get(mutation ? `${virusNameKey(name)}\u0000${virusNameKey(mutation)}` : virusNameKey(name));
}

/** Owner 2026-11-29 (round 4, «чтобы они все учитывались»): the numbers of an entry from «База вирусов» — «ХП 1000–2000 · 16 ст/с · 7,5 ст». */
function EntryStats({ calc }: { calc: VirusCalc | undefined }) {
  if (!calc) return null;
  const parts = [
    calc.stats.hp.length ? `ХП ${spanText(calc.stats.hp)}` : "",
    calc.stats.speed.length ? `${spanText(calc.stats.speed)} ${calcParamUnits.speed}` : "",
    calc.stats.height.length ? `${spanText(calc.stats.height)} ${calcParamUnits.height}` : "",
  ].filter(Boolean);
  return parts.length ? <small className="combo-entry-stats">{parts.join(" · ")}</small> : null;
}

const calcWords = {
  title: "РАСЧЁТ",
  estimate: "ОЦЕНКА",
  survival: (value: number) => `выживание носителя ${value} %`,
  counted: (counted: number, total: number) => `Учтено ${counted} из ${total} · среднее по ×N`,
  none: "Нет данных для расчёта.",
  abilities: "СПОСОБНОСТИ СМЕСИ",
  minuses: "МИНУСЫ",
  noMinuses: "Минусов по данным нет",
} as const;

/**
 * Owner 2026-11-30 (round 5): the calculator of the combination (lib/combination-calc.ts) — the estimate, the numbers of the mix, its abilities with
 * the virus each comes from, and the minuses; every entry with no data, and what is closed to the viewer, is said, never guessed.
 */
function CombinationCalcView({ combination, statsOf }: { combination: VirusCombination; statsOf: (name: string, mutation?: string) => VirusCalc | undefined }) {
  const result = calculateCombination(combination, statsOf);
  if (!result.total) return null;
  if (!result.counted) return <p className="combo-calc-empty">{calcWords.none}{result.closed ? " Часть данных закрыта допуском." : ""}</p>;
  return <div className="combo-calc">
    <div className={`combo-calc-verdict is-${result.verdict}`}>
      <span>{calcWords.estimate}</span>
      <strong>{calcVerdictLabels[result.verdict]}</strong>
      <small>{result.score} % · {calcWords.survival(result.survival)}</small>
    </div>
    <div className="calc-tiles">
      {CALC_PARAMS.map((param) => { const span = result.stats[param]; return <section key={param} className="calc-tile">
        <h4>{calcParamLabels[param]}</h4>
        <strong className="calc-tile-value">{span ? (span.min === span.max ? numberText(span.min) : `${numberText(span.min)}–${numberText(span.max)}`) : "—"}{span && (param === "speed" || param === "height") && <small> {calcParamUnits[param]}</small>}</strong>
      </section>; })}
    </div>
    {result.abilities.length > 0 && <div className="calc-block">
      <h4>{calcWords.abilities}</h4>
      <ul className="combo-calc-abilities">{result.abilities.map((ability) => <li key={ability.name}><b>{ability.name}</b><span>{ability.from}{ability.cooldown !== null ? ` · КД ${numberText(ability.cooldown)} с` : ""}{ability.duration !== null ? ` · ${numberText(ability.duration)} с` : ""}</span></li>)}</ul>
    </div>}
    <div className="calc-block">
      <h4>{calcWords.minuses}</h4>
      {result.minuses.length ? <ul className="combo-phrases is-cons">{result.minuses.map((line) => <li key={line}><span className="combo-phrase-mark" aria-hidden="true">−</span>{line}</li>)}</ul> : <p className="combo-phrases-empty">{calcWords.noMinuses}</p>}
    </div>
    <p className="combo-calc-note">{calcWords.counted(result.counted, result.total)}</p>
  </div>;
}

export function CombinationRecord({ combination, edit, statsOf = () => undefined, exporting = false }: {
  combination: VirusCombination;
  edit?: CombinationEdit;
  statsOf?: (name: string, mutation?: string) => VirusCalc | undefined;
  /**
   * Owner 2026-12-02 (plan step 1): the copy the PNG is made of (components/portia-combination-png.tsx). The photo of the result stays
   * behind: it lives on the site's storage by its address, and the closed policy of the file (lib/portia-template-export.ts) carries an
   * image only as data inside the file. The row of cards, the resets, the pros, the cons and the calculation all travel.
   */
  exporting?: boolean;
}) {
  const change = (update: (item: VirusCombination) => void) => edit?.change(combination.id, update);
  const picture = <MediaBlock src={combination.image} framing={combination.imageFraming} alt={combination.name || combinationCopy.resultLabel} label={combinationCopy.resultLabel} recordId={`${combination.id}:result`} priority="hero" />;
  const slots = combinationSlots(combination);
  return <div className="record-body content-fade combination-record">
    <header className="record-header">
      <div>
        <span className="record-code">{combinationCopy.code(filledCardCount(combination))}</span>
        <h2>{edit ? edit.text({ value: combination.name, label: combinationCopy.name, onCommit: (text) => change((item) => { item.name = text; }) }) : combination.name}</h2>
      </div>
      {edit?.tools(combination)}
    </header>
    <div className="record-document">
      <DossierSection index="01" title={combinationCopy.sequence}>
        <SourceLegend />
        {/* Owner 2026-11-29 (round 3): a card holds several viruses and pathogens in its own order, each with its count. In the editor every place takes
            entries («+ ВИРУС» opens the picker at once; ↑ ↓ move an entry inside its card, × takes it out); a card is held to reorder (the shared drag of
            the editor, lib/drag-order.ts). An empty place says it is empty. */}
        <ol className={`combo-sequence${edit ? " is-edit" : ""}`}>
          {slots.map((card, index) => {
            const number = two(index + 1);
            const entries = card?.entries ?? [];
            const stored = index < combination.cards.length;
            const label = entries.length ? entries.map((entry) => (entry.withheld ? combinationCopy.withheld : entry.name)).join(", ") : combinationCopy.emptySlot;
            const lone = entries.length === 1 && !entries[0].withheld ? entries[0].source : undefined;
            const total = cardTotal(card);
            const adder = edit && entries.length < MAX_CARD_ENTRIES && cardRoom(card) > 0
              ? <VirusPicker value="" adding={combinationCopy.entryAdd} addingLabel={combinationCopy.entryAddLabel(number)} choices={edit.choices} onPick={(choice) => change((item) => { addCardEntry(item, index, choice); })} />
              : null;
            // Owner 2026-11-29 (round 4, «как настоящая карта»): a playing card — a double frame, «КАРТА 0N» in the top corner and upside down in the
            // bottom one, the number large and faint in the middle, five pips at the foot (how many of five the card holds).
            return <li key={`card-${index}`} className={`combo-slot combo-card${entries.length ? "" : " is-empty"}${entries.some((entry) => entry.withheld) ? " is-withheld" : ""}`} {...(lone ? { "data-source": lone } : {})} {...(edit && stored ? { "data-sort-index": index } : {})}>
              <span className="combo-slot-head">
                <span className="combo-slot-index">{combinationCopy.slot(number)}</span>
                {edit && stored && edit.cardHandle?.(combination, index, `${number} ${label}`)}
                {edit && stored && <button type="button" className="combo-slot-remove" aria-label={`${combinationCopy.cardRemove}: ${number}`} title={combinationCopy.cardRemove} onClick={() => change((item) => { item.cards.splice(index, 1); })}><span aria-hidden="true">×</span></button>}
              </span>
              {entries.length > 0 && <ul className="combo-entries" aria-label={combinationCopy.entries(number)}>
                {entries.map((entry, at) => <li key={at} className={`combo-entry${entry.withheld ? " is-withheld" : ""}`} data-source={entry.withheld ? undefined : entry.source}>
                  {edit ? <>
                    <VirusPicker value={entry.withheld ? "" : combinationEntryLabel(entry.name, entry.mutation)} source={entry.withheld ? undefined : entry.source} choices={edit.choices} onPick={(choice) => change((item) => { setCardEntry(item, index, at, { choice }); })} />
                    <span className="combo-entry-tools">
                      <CountField value={entry.count} max={Math.max(1, cardRoom(card, at))} onChange={(count) => change((item) => { setCardEntry(item, index, at, { count }); })} />
                      {entries.length > 1 && <>
                        <button type="button" className="combo-entry-move" disabled={at === 0} aria-label={`${combinationCopy.entryUp}: ${entry.name}`} title={combinationCopy.entryUp} onClick={() => change((item) => { moveCardEntry(item, index, at, at - 1); })}><span aria-hidden="true">↑</span></button>
                        <button type="button" className="combo-entry-move" disabled={at === entries.length - 1} aria-label={`${combinationCopy.entryDown}: ${entry.name}`} title={combinationCopy.entryDown} onClick={() => change((item) => { moveCardEntry(item, index, at, at + 1); })}><span aria-hidden="true">↓</span></button>
                      </>}
                      <button type="button" className="combo-slot-remove combo-entry-remove" aria-label={`${combinationCopy.entryRemove}: ${entry.withheld ? combinationCopy.withheld : entry.name}`} title={combinationCopy.entryRemove} onClick={() => change((item) => { removeCardEntry(item, index, at); })}><span aria-hidden="true">×</span></button>
                    </span>
                    {!entry.withheld && <EntryStats calc={statsOf(entry.name, entry.mutation)} />}
                  </> : <>
                    <strong className="combo-slot-name">{!entry.withheld && <SourceMark source={entry.source} />}{entry.withheld ? combinationCopy.withheld : combinationEntryLabel(entry.name, entry.mutation)}</strong>
                    <span className="combo-slot-count">×{entry.count}</span>
                    {!entry.withheld && <EntryStats calc={statsOf(entry.name, entry.mutation)} />}
                  </>}
                </li>)}
              </ul>}
              {adder ?? (!entries.length && <span className="combo-slot-empty">{combinationCopy.emptySlot}</span>)}
              <span className="combo-card-mark" aria-hidden="true">{number}</span>
              <span className="combo-card-foot">
                <span className="combo-card-pips" role="img" aria-label={combinationCopy.fill(total)} title={combinationCopy.fill(total)}>{Array.from({ length: MAX_CARD_TOTAL }, (_, pip) => <i key={pip} className={pip < total ? "is-on" : undefined} />)}</span>
                <span className="combo-card-corner" aria-hidden="true">{combinationCopy.slot(number)}</span>
              </span>
            </li>;
          })}
          {/* Owner 2026-11-29 (round 3): not five — «+ КАРТА» adds a place at the end (the normalizer keeps at most MAX_COMBINATION_CARDS). */}
          {edit && slots.length < MAX_COMBINATION_CARDS && <li className="combo-slot is-empty is-add">
            <button type="button" className="combo-slot-add combo-card-add" aria-label={combinationCopy.cardAddLabel} onClick={() => change((item) => { addCombinationCard(item); })}>{combinationCopy.cardAdd}</button>
          </li>}
        </ol>
        {/* Owner 2026-12-02 (round 11, «сбрасывать у следующей карты — не в самой карте»): the resets stand under the row, one line per passage
            from a card to the next; the card itself keeps only its viruses. */}
        {combination.cards.length > 1 && <ul className="combo-resets">
          {combination.cards.slice(0, -1).map((card, index) => <li key={index} className="combo-reset-row">
            <span className="combo-reset-label">{combinationCopy.resetsFrom(two(index + 1), two(index + 2))}</span>
            {edit ? <span className="calc-chips" role="group" aria-label={combinationCopy.resetsFrom(two(index + 1), two(index + 2))}>
              {CALC_RESETS.map((reset) => <button key={reset} type="button" className="calc-chip" aria-pressed={!!card.resets?.includes(reset)}
                onClick={() => change((item) => { const target = item.cards[index]; if (!target) return; const list = target.resets ? [...target.resets] : []; const at = list.indexOf(reset); if (at >= 0) list.splice(at, 1); else list.push(reset); if (list.length) target.resets = CALC_RESETS.filter((one) => list.includes(one)); else delete target.resets; })}>{calcResetLabels[reset]}</button>)}
            </span> : <b>{card.resets?.length ? card.resets.map((reset) => calcResetLabels[reset]).join(", ") : combinationCopy.resetsNone}</b>}
          </li>)}
        </ul>}
      </DossierSection>
      <section className="combo-outcome">
        {!exporting && <div className="combo-result">
          <div className="section-kicker"><span>02</span>{combinationCopy.result}</div>
          {edit ? edit.image(combination, picture) : picture}
        </div>}
        <div className="combo-verdict">
          {(["pros", "cons"] as const).map((side, sideIndex) => <div key={side} className={`combo-verdict-side is-${side}`}>
            <div className="section-kicker"><span>{two(sideIndex + 3)}</span>{combinationCopy[side]}</div>
            {edit
              ? <PhraseEditor side={side} chosen={combination[side]} choices={phraseChoices(edit.catalog, combination, side)} onToggle={(text) => change((item) => { const list = item[side]; const at = list.indexOf(text); if (at >= 0) list.splice(at, 1); else list.push(text); })} onAdd={(text) => edit.addPhrase(combination.id, side, text)} />
              : combination[side].length
                ? <ul className={`combo-phrases is-${side}`}>{combination[side].map((text) => <li key={text}><span className="combo-phrase-mark" aria-hidden="true">{side === "pros" ? "+" : "−"}</span>{text}</li>)}</ul>
                : <p className="combo-phrases-empty">{side === "pros" ? combinationCopy.noPros : combinationCopy.noCons}</p>}
          </div>)}
        </div>
      </section>
      <DossierSection index="05" title={calcWords.title}><CombinationCalcView combination={combination} statsOf={statsOf} /></DossierSection>
      {(edit || combination.notes.trim()) && <DossierSection index="06" title={combinationCopy.notes}>
        {edit ? edit.text({ value: combination.notes, label: combinationCopy.notesLabel, multiline: true, className: "lead-copy combo-notes", placeholder: combinationCopy.notesPlaceholder, onCommit: (text) => change((item) => { item.notes = text; }) }) : <p className="lead-copy combo-notes">{combination.notes}</p>}
      </DossierSection>}
      <footer className="record-footer"><span>{combinationCopy.footer}</span><span>{combinationSequenceLine(combination)}</span></footer>
    </div>
  </div>;
}

/** The count of an entry: typed freely, written to the draft while it is a whole number 1..max (what the card's other entries leave of five), put back to the stored one when left empty. */
function CountField({ value, max, onChange }: { value: number; max: number; onChange: (count: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <label className="combo-slot-count is-edit"><span aria-hidden="true">×</span><span className="sr-only">{combinationCopy.count}</span>
    <input type="number" inputMode="numeric" min={1} max={max} step={1} value={typed ?? String(value)}
      onChange={(event) => { const text = event.target.value; setTyped(text); const count = Number(text); if (Number.isInteger(count) && count >= 1 && count <= max && count !== value) onChange(count); }}
      onBlur={() => setTyped(null)} />
  </label>;
}

/**
 * The compact searchable drop-down of a card: the button with the chosen name (or «+ КАРТА 0N» on the first empty place), a press opens the search
 * field and the names. Owner 2026-11-29 (round 2, «можно взять только один вирус»): a press on a name never loses to the field's blur (Safari and
 * phones do not focus a pressed button, the panel closed before the press landed) — the names keep the focus in the field, and the panel closes on a
 * pick, Esc, a press outside or a Tab away. Up and down walk the names, Enter takes the lit one.
 */
export function VirusPicker({ value, source, choices, onPick, adding, addingLabel }: { value: string; source?: VirusSource; choices: readonly CombinationChoice[]; onPick: (choice: CombinationChoice) => void; adding?: string; addingLabel?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [lit, setLit] = useState(0);
  const listId = useId();
  const box = useRef<HTMLSpanElement>(null);
  const needle = normalizeSearch(query.trim());
  const names = choices.filter((choice) => typeof choice?.name === "string" && normalizeSearch(combinationEntryLabel(choice.name, choice.mutation)).includes(needle));
  const litAt = Math.min(lit, names.length - 1);
  const close = () => { setOpen(false); setQuery(""); setLit(0); };
  const pick = (choice: CombinationChoice) => { onPick(choice); close(); };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node | null)) { setOpen(false); setQuery(""); setLit(0); } };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);
  const leave = (event: FocusEvent<HTMLSpanElement>) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) close(); };
  const keys = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (!open) return;
    if (event.key === "Escape") { event.stopPropagation(); close(); return; }
    if (!(event.target instanceof HTMLInputElement)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setLit(Math.max(0, Math.min(names.length - 1, litAt + (event.key === "ArrowDown" ? 1 : -1)))); }
    if (event.key === "Enter" && names.length) { event.preventDefault(); pick(names[Math.max(0, litAt)]); }
  };
  return <span ref={box} className={`combo-picker${adding ? " is-adding" : ""}`} onBlur={leave} onKeyDown={keys}>
    {adding
      ? <button type="button" className="combo-slot-add" aria-expanded={open} aria-controls={listId} aria-label={addingLabel} onClick={() => (open ? close() : setOpen(true))}>{adding}</button>
      : <button type="button" className="combo-picker-toggle" aria-expanded={open} aria-controls={listId} aria-label={`${combinationCopy.virusPick}: ${value || combinationCopy.virusNone}`} onClick={() => (open ? close() : setOpen(true))}>
        <strong className={`combo-slot-name${value ? "" : " is-none"}`}>{value && <SourceMark source={source} />}{value || combinationCopy.virusPick}</strong><span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>}
    {open && <span className="combo-picker-panel" id={listId}>
      <input type="search" autoFocus value={query} onChange={(event) => { setQuery(event.target.value); setLit(0); }} placeholder={combinationCopy.virusSearch} aria-label={combinationCopy.virusSearch} />
      <span className="combo-picker-list" role="listbox" aria-label={combinationCopy.virusPick}>
        {names.map((choice, index) => <button key={`${choice.source}:${choice.name}:${choice.mutation ?? ""}`} type="button" role="option" tabIndex={-1} aria-selected={combinationEntryLabel(choice.name, choice.mutation) === value && choice.source === source} className={index === litAt ? "is-lit" : undefined}
          onMouseDown={(event) => event.preventDefault()} onPointerEnter={() => setLit(index)} onClick={() => pick(choice)}><SourceMark source={choice.source} />{combinationEntryLabel(choice.name, choice.mutation)}</button>)}
        {!names.length && <span className="combo-picker-empty">{combinationCopy.virusNoMatch}</span>}
      </span>
      <SourceLegend />
    </span>}
  </span>;
}

/**
 * The pros or the cons of a record in the editor. Owner 2026-11-29 (round 4, «верни визуал прошлый»): the same rows the visitor reads (green «+», red
 * «−»), each with «×»; the field under them writes a new phrase (Enter or leaving it), and offers the phrases of the shared catalog not picked yet.
 */
function PhraseEditor({ side, chosen, choices, onToggle, onAdd }: { side: PhraseSide; chosen: readonly string[]; choices: readonly string[]; onToggle: (text: string) => void; onAdd: (text: string) => void }) {
  const [typed, setTyped] = useState("");
  const listId = useId();
  const mark = side === "pros" ? "+" : "−";
  const add = () => { const text = typed.trim(); if (!text) return; onAdd(text); setTyped(""); };
  const rest = choices.filter((text) => !chosen.includes(text));
  return <div className={`combo-phrase-editor is-${side}`}>
    {chosen.length > 0 && <ul className={`combo-phrases is-${side}`} aria-label={combinationCopy.phrasePick[side]}>
      {chosen.map((text) => <li key={text}><span className="combo-phrase-mark" aria-hidden="true">{mark}</span><span className="combo-phrase-text">{text}</span>
        <button type="button" className="combo-slot-remove combo-phrase-remove" aria-label={`${combinationCopy.phraseRemove}: ${text}`} title={combinationCopy.phraseRemove} onClick={() => onToggle(text)}><span aria-hidden="true">×</span></button>
      </li>)}
    </ul>}
    <label className="combo-phrase-add"><span className="combo-phrase-mark" aria-hidden="true">{mark}</span>
      <input className="combo-phrase-input" value={typed} list={rest.length ? listId : undefined} onChange={(event) => setTyped(event.target.value)} placeholder={combinationCopy.phraseAdd[side]} aria-label={combinationCopy.phraseAddLabel[side]}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} onBlur={add} />
    </label>
    {rest.length > 0 && <datalist id={listId}>{rest.map((text) => <option key={text} value={text} />)}</datalist>}
  </div>;
}
