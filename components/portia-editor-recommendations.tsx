"use client";

import type { ReactNode } from "react";
import type { PortiaContent } from "@/lib/portia-content";
import { recommendationKindLabel, recommendationSuggestions } from "@/lib/recommendation-suggestions";

/**
 * «Рекомендации» (owner 2026-11-26, batch 9): the phrases flow left to right and wrap, as the visitor's chips under the search do (not one per line),
 * and «Можно добавить» offers what of the site is not recommended yet — a press adds it at the end of the list.
 */
export function RecommendationBoard({ draft, onAdd, empty }: { draft: PortiaContent; onAdd: (text: string) => void; empty?: ReactNode }) {
  const items = draft.searchRecommendations.map((text, index) => ({ text, index })).filter(({ text }) => text.trim());
  const suggestions = recommendationSuggestions(draft);
  return <div className="recommendation-preview" aria-label="Список вариантов рекомендаций">
    <h3>Все варианты · {items.length}</h3>
    {items.length > 0 && <div className="recommendation-chips">{items.map(({ text, index }) => <span className="recommendation-preview-item" key={index}><small>{String(index + 1).padStart(2, "0")}</small><span>{text}</span></span>)}</div>}
    {/* the empty list's line is the editor's own (D-58: its hints stay in the editor file) */}
    {empty}
    {suggestions.length > 0 && <div className="search-recommendations recommendation-suggestions" role="group" aria-label="Можно добавить в рекомендации">
      <span>МОЖНО ДОБАВИТЬ</span>
      <div>{suggestions.map((item) => <button type="button" key={`${item.kind}:${item.text}`} title={`${recommendationKindLabel[item.kind]} · добавить в рекомендации`} onClick={() => onAdd(item.text)}>+ {item.text}</button>)}</div>
    </div>}
  </div>;
}
