import { useEffect, useState } from "react";
import { indexTeamCues, noteChoices } from "./agenda-note-view";
import { getActiveLanguage } from "./i18n";

type Note = { itemId: string; category: string; categoryKey?: string; note: string };
type Payload = { columns: { key: string; label: string }[]; notes: Note[]; importedNotes?: Note[] | null };
type Cue = { agendaItemId?: string; label: string };

export function RosterTeamNotes({ departmentId, eventId, category, cues, onOpen }: {
  onOpen: (cue: Cue, focus: string) => void;
  departmentId: string; eventId: string; category: string; cues: Cue[];
}) {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Map<string, (Note & { focus: string })[]> | null>();
  const [title, loading, unavailable, empty, refresh] = {
    en: ["Team notes", "Loading…", "Notes unavailable.", "No visible team notes for these cues.", "Refresh notes"],
    de: ["Teamnotizen", "Laden…", "Notizen nicht verfügbar.", "Keine sichtbaren Teamnotizen zu diesen Punkten.", "Notizen aktualisieren"],
    fr: ["Notes d’équipe", "Chargement…", "Notes indisponibles.", "Aucune note visible pour ces éléments.", "Actualiser les notes"],
    it: ["Note della squadra", "Caricamento…", "Note non disponibili.", "Nessuna nota visibile per queste voci.", "Aggiorna note"],
  }[getActiveLanguage()];
  const itemIds = JSON.stringify(cues.map(cue => cue.agendaItemId).filter(Boolean));
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/events/" + encodeURIComponent(eventId) + "/agenda-group-notes", {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json() as Payload;
        const imported = data.importedNotes ?? [];
        const choices = noteChoices(data.columns.filter(column => column.key === category),
          [...new Set(imported.map(note => note.category).filter(label => label.trim().toLowerCase() === category))]);
        const visibleIds = new Set<string>(JSON.parse(itemIds));
        const notes = new Map<string, (Note & { focus: string })[]>();
        for (const choice of choices) {
          for (const [id, entries] of indexTeamCues([choice], choice.id, data.notes, imported)) {
            if (!visibleIds.has(id)) continue;
            const group = notes.get(id) ?? [];
            group.push(...entries.map(note => ({ ...note, focus: choice.id })));
            notes.set(id, group);
          }
        }
        if (!controller.signal.aborted) setResult(notes);
      } catch {
        if (!controller.signal.aborted) setResult(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [departmentId, eventId, category, itemIds, open, revision]);
  const visible = cues.flatMap(cue => cue.agendaItemId ? (result?.get(cue.agendaItemId) ?? []).map(note => ({ cue, note })) : []);
  return <details className="roster-team-notes" onToggle={event => {
    setOpen(event.currentTarget.open);
    if (!event.currentTarget.open) setResult(undefined);
  }}>
    <summary>{title}</summary>
    {open && <>
      {visible.length ? <ul>{visible.map(({ cue, note }, index) => <li key={index} data-no-translate>
        <button type="button" className="staffing-person-link" onClick={() => onOpen(cue, note.focus)}>
          {cue.label} · {note.category}
        </button>
        <div style={{ whiteSpace: "pre-wrap" }}>{note.note}</div>
      </li>)}</ul> : <span role="status">{result === undefined ? loading : result === null ? unavailable : empty}</span>}
      {result !== undefined && <button type="button" className="button button-secondary" onClick={() => {
        setResult(undefined);
        setRevision(value => value + 1);
      }}>{refresh}</button>}
    </>}
  </details>;
}
