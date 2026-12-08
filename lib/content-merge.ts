// Owner 2026-12-08 («когда несколько редакторов работают в одно время — скудное, как костыль, решение»): the edits of two editors are merged record by
// record, not section by section. Three copies: the one this editor started from (base), this editor's draft (mine) and the newest stored copy
// (theirs). What only one side changed is taken from that side; what both changed the same way is taken once; only a record both changed
// differently is a conflict, and the editor picks «моё» or «их» for it. Pure, no I/O: the editor and the tests use it alike.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A record both editors changed differently. `path` locates it, `label` names it for the editor. */
export type MergeConflict = { key: string; path: (string | number)[]; label: string; mine: Json | undefined; theirs: Json | undefined };
export type MergeResult<T> = { merged: T; conflicts: MergeConflict[] };
/** The editor's pick for each conflict key; a conflict with no pick keeps «моё». */
export type MergeChoices = Readonly<Record<string, "mine" | "theirs">>;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isRecord = (value: unknown): value is Record<string, Json> => !!value && typeof value === "object" && !Array.isArray(value);
const idOf = (value: unknown): string | null => (isRecord(value) && typeof value.id === "string" && value.id ? value.id : null);
/** An array is merged item by item only when every item of all three copies carries its own unique id. */
const keyed = (...lists: unknown[][]) => lists.every((list) => {
  const ids = list.map(idOf);
  return ids.every((id) => id !== null) && new Set(ids).size === ids.length;
});
const labelOf = (value: unknown, fallback: string) => {
  if (!isRecord(value)) return fallback;
  for (const field of ["name", "title", "code", "id"]) if (typeof value[field] === "string" && (value[field] as string).trim()) return (value[field] as string).trim();
  return fallback;
};

const ABSENT = Symbol("absent");
type Maybe = Json | typeof ABSENT;

function mergeValue(base: Maybe, mine: Maybe, theirs: Maybe, path: (string | number)[], label: string, conflicts: MergeConflict[], choices: MergeChoices): Maybe {
  if (same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  // Both changed differently: look inside when all three are of the same shape, so two edits of different fields of one record both stay.
  if (base !== ABSENT && mine !== ABSENT && theirs !== ABSENT) {
    if (isRecord(base) && isRecord(mine) && isRecord(theirs)) return mergeObject(base, mine, theirs, path, label, conflicts, choices);
    if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs) && keyed(base, mine, theirs)) return mergeList(base, mine, theirs, path, label, conflicts, choices);
  }
  const key = path.join("/");
  conflicts.push({ key, path, label, mine: mine === ABSENT ? undefined : mine, theirs: theirs === ABSENT ? undefined : theirs });
  return choices[key] === "theirs" ? theirs : mine;
}

function mergeObject(base: Record<string, Json>, mine: Record<string, Json>, theirs: Record<string, Json>, path: (string | number)[], label: string, conflicts: MergeConflict[], choices: MergeChoices): Json {
  const out: Record<string, Json> = {};
  const keys = [...new Set([...Object.keys(theirs), ...Object.keys(mine), ...Object.keys(base)])];
  const at = (record: Record<string, Json>, key: string): Maybe => (Object.prototype.hasOwnProperty.call(record, key) ? record[key] : ABSENT);
  for (const key of keys) {
    const value = mergeValue(at(base, key), at(mine, key), at(theirs, key), [...path, key], label, conflicts, choices);
    if (value !== ABSENT) out[key] = value;
  }
  return out;
}

/** A list of records with ids: each record merged on its own; the order is theirs, with my new records placed after the record they followed. */
function mergeList(base: Json[], mine: Json[], theirs: Json[], path: (string | number)[], label: string, conflicts: MergeConflict[], choices: MergeChoices): Json {
  const byId = (list: Json[]) => new Map(list.map((item) => [idOf(item)!, item] as const));
  const [b, m, t] = [byId(base), byId(mine), byId(theirs)];
  const merged = new Map<string, Json>();
  for (const id of new Set([...t.keys(), ...m.keys(), ...b.keys()])) {
    const value = mergeValue(b.get(id) ?? ABSENT, m.get(id) ?? ABSENT, t.get(id) ?? ABSENT, [...path, id], labelOf(m.get(id) ?? t.get(id) ?? b.get(id), label), conflicts, choices);
    if (value !== ABSENT) merged.set(id, value);
  }
  // Order: when only I reordered, mine; otherwise theirs, and a record of mine they do not have goes after the record that precedes it in mine.
  const order = (list: Json[]) => list.map((item) => idOf(item)!);
  const ids = same(order(base), order(theirs)) && !same(order(base), order(mine)) ? order(mine) : order(theirs);
  const result = ids.filter((id) => merged.has(id));
  order(mine).forEach((id, index) => {
    if (!merged.has(id) || result.includes(id)) return;
    const before = order(mine).slice(0, index).reverse().find((previous) => result.includes(previous));
    result.splice(before === undefined ? 0 : result.indexOf(before) + 1, 0, id);
  });
  for (const id of merged.keys()) if (!result.includes(id)) result.push(id);
  return result.map((id) => merged.get(id)!);
}

/** Merges the stored copy (theirs) into this editor's draft (mine), both made from base. A section's name is the top key of the content. */
export function mergeContent<T extends object>(base: T, mine: T, theirs: T, choices: MergeChoices = {}): MergeResult<T> {
  const conflicts: MergeConflict[] = [];
  const merged = mergeObject(base as unknown as Record<string, Json>, mine as unknown as Record<string, Json>, theirs as unknown as Record<string, Json>, [], "", conflicts, choices);
  return { merged: merged as unknown as T, conflicts };
}
