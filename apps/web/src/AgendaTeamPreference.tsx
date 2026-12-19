import { useState } from "react";
import { getActiveLanguage } from "./i18n";
import { readTeamPreference, teamFocus, teamIds, type NoteView } from "./agenda-note-view";

const labels = {
  en: ["Use this team for other events in this tab", "Clear default team", "Team unavailable for this event"],
  de: ["Dieses Team für weitere Anlässe in diesem Tab verwenden", "Standardteam entfernen", "Team bei diesem Anlass nicht verfügbar"],
  fr: ["Utiliser cette équipe pour les autres événements de cet onglet", "Effacer l’équipe par défaut", "Équipe indisponible pour cet événement"],
  it: ["Usa questa squadra per altri eventi in questa scheda", "Rimuovi squadra predefinita", "Squadra non disponibile per questo evento"],
};

export function useTeamPreference(accountId: string | undefined, departmentId: string) {
  const key = accountId && departmentId ? "smart-church:agenda-team:" + JSON.stringify([accountId, departmentId]) : "";
  const [saved, setSaved] = useState(() => ({ key, value: readTeamPreference(key) }));
  const preferred = saved.key === key ? saved.value : readTeamPreference(key);
  function remember(value: string) {
    try {
      if (value) window.sessionStorage.setItem(key, value);
      else window.sessionStorage.removeItem(key);
    } catch { /* Retain the choice in this mounted schedule when storage is unavailable. */ }
    setSaved({ key, value });
  }
  return { preferred, remember: key ? remember : undefined };
}

export function unavailableTeam() { return labels[getActiveLanguage()][2]; }

export function AgendaTeamPicker({ view, choices, disabled }: {
  view: NoteView; choices: { id: string; label: string }[]; disabled?: boolean;
}) {
  const wanted = new Set(teamIds(view.focus));
  const selected = choices.filter(choice => !view.focus || wanted.has(choice.id));
  const missing = wanted.size - selected.length;
  const language = getActiveLanguage();
  const recovery = missing > 0 && selected.length > 0 && <div>
    <p role="status">{{ en: "Unavailable teams", de: "Nicht verfügbare Teams", fr: "Équipes indisponibles", it: "Squadre non disponibili" }[language]} · {missing}</p>
    <button type="button" className="button button-secondary" disabled={disabled}
      onClick={() => view.setFocus(teamFocus(selected))}>
      {{ en: "Use available teams for this event", de: "Verfügbare Teams für diesen Anlass verwenden",
        fr: "Utiliser les équipes disponibles pour cet événement", it: "Usa le squadre disponibili per questo evento" }[language]}
      {" · "}<span data-no-translate>{selected.map(choice => choice.label).join(" + ")}</span>
    </button>
  </div>;
  if (choices.length < 2) return recovery || null;
  return <>{recovery}<details>
    <summary>{{ en: "Choose teams", de: "Teams auswählen", fr: "Choisir les équipes", it: "Scegli squadre" }[getActiveLanguage()]} · {selected.length}</summary>
    {choices.map(choice => {
      const checked = !view.focus || wanted.has(choice.id);
      return <label key={choice.id} className="event-all-day-toggle">
        <input type="checkbox" checked={checked} disabled={disabled || (checked && selected.length === 1)}
          onChange={event => {
            const next = choices.filter(item => item.id === choice.id ? event.currentTarget.checked : !view.focus || wanted.has(item.id));
            view.setFocus(teamFocus(next));
          }} />
        <span data-no-translate>{choice.label}</span>
      </label>;
    })}
  </details></>;
}

export function AgendaTeamPreference({ view, missing }: { view: NoteView; missing: boolean }) {
  if (!view.remember) return null;
  const [save, clear] = labels[getActiveLanguage()];
  return <>
    {view.focus && !missing && view.focus !== view.preferred &&
      <button type="button" className="button button-secondary" onClick={() => view.remember?.(view.focus)}>{save}</button>}
    {view.preferred && <button type="button" className="button button-quiet" onClick={() => {
      if (missing || view.focus === view.preferred) view.setFocus("");
      view.remember?.("");
    }}>{clear}</button>}
  </>;
}
