"use client";

import type { MergeConflict } from "@/lib/content-merge";

// Owner 2026-12-08: two editors at once. The editor merges the newest stored copy into the draft record by record (lib/content-merge.ts); only a
// record both changed differently reaches this panel, one line each, with «Оставить моё» / «Взять их». Not a modal (D-09): it sits under the bar.

const sectionNames: Record<string, string> = {
  viruses: "База вирусов", combinations: "Комбинации", combinationRules: "Правила сочетаний", infoSections: "Информация", guideSections: "Справочник",
  broadcasts: "Сводка", formattedText: "Текст", recycleFiles: "Корзина", searchRecommendations: "Рекомендации",
};

const preview = (value: unknown) => {
  if (value === undefined) return "удалено";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > 90 ? `${flat.slice(0, 89)}…` : flat || "пусто";
};

export type MergeState = { conflicts: MergeConflict[]; choices: Record<string, "mine" | "theirs"> };

export function MergePanel({ state, onChoose, onApply }: { state: MergeState; onChoose: (key: string, side: "mine" | "theirs") => void; onApply: () => void }) {
  return (
    <section className="editor-conflict-panel editor-merge-panel" role="alert">
      <h2>Другой редактор менял те же записи</h2>
      <p>Остальные правки уже сведены вместе.</p>
      <p>Выберите вариант в каждой строке.</p>
      <ol className="editor-merge-list">
        {state.conflicts.map((conflict) => {
          const side = state.choices[conflict.key] ?? "mine";
          const where = [sectionNames[String(conflict.path[0])] ?? String(conflict.path[0]), conflict.label].filter(Boolean).join(" · ");
          return (
            <li key={conflict.key}>
              <strong>{where}</strong>
              <div className="editor-merge-sides" role="group" aria-label={`${where}: что оставить`}>
                <button type="button" className="secondary-control" aria-pressed={side === "mine"} onClick={() => onChoose(conflict.key, "mine")}>Оставить моё<small>{preview(conflict.mine)}</small></button>
                <button type="button" className="secondary-control" aria-pressed={side === "theirs"} onClick={() => onChoose(conflict.key, "theirs")}>Взять их<small>{preview(conflict.theirs)}</small></button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="editor-conflict-actions"><button type="button" className="primary-control" onClick={onApply}>Свести и продолжить</button></div>
    </section>
  );
}
