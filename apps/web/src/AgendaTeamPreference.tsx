import { useState } from "react";
import { getActiveLanguage } from "./i18n";
import { readTeamPreference, type NoteView } from "./agenda-note-view";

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
