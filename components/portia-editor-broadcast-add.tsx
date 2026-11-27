"use client";

import type { Broadcast } from "@/lib/portia-content";
import { broadcastKindCopy, type BroadcastTab } from "@/lib/broadcasts";

/**
 * Owner 2026-11-27 (batch 14, «тип определяется только вкладкой»): the kind of a record of «Сводка» is chosen once, by the button that adds it — the
 * tab «Новости» adds a news item, the tab «Квесты» a weekly quest or a task — and a record never changes kind (it had a «Тип» choice that moved it to
 * another tab). Beside each button, one quiet line says what the kind is (lib/broadcasts.ts, where the words live).
 */
export function BroadcastAddButtons({ tab, onAdd }: { tab: BroadcastTab; onAdd: (type: Broadcast["type"]) => void }) {
  const kinds: Broadcast["type"][] = tab === "news" ? ["news"] : ["quest", "task"];
  return <div className="broadcast-add-kinds">
    {kinds.map((kind) => <span className="broadcast-add-kind" key={kind}>
      <button className="secondary-control" type="button" onClick={() => onAdd(kind)}>{broadcastKindCopy[kind].add}</button>
      <small className="broadcast-kind-hint">{broadcastKindCopy[kind].hint}</small>
    </span>)}
  </div>;
}
