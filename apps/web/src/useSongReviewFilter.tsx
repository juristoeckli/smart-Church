import { useEffect, useMemo, useState } from "react";
import { getActiveLanguage } from "./i18n";

type Row = { id: string; reviewed: boolean };
const labels = {
  en: ["Song usage", "All events", "Awaiting review", "Reviewed", "Loading reviews…", "Retry loading reviews"],
  de: ["Liednutzung", "Alle Veranstaltungen", "Prüfung ausstehend", "Geprüft", "Prüfungen werden geladen…", "Erneut laden"],
  fr: ["Utilisation des chants", "Tous les événements", "À vérifier", "Vérifiés", "Chargement…", "Réessayer"],
  it: ["Utilizzo dei canti", "Tutti gli eventi", "Da verificare", "Verificati", "Caricamento…", "Riprova"]
};

export function useSongReviewFilter(departmentId: string, events: readonly unknown[], showAllDates: () => void) {
  const [mode, setMode] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);
  const scope = useMemo(() => ({ departmentId, events, revision, active: !!mode }), [departmentId, events, revision, !!mode]);
  const [result, setResult] = useState<{ scope: typeof scope; rows: Row[] | null }>();
  useEffect(() => {
    if (!scope.departmentId || !scope.active) return;
    const controller = new AbortController();
    void fetch("/api/events/reviews/song-usage", {
      headers: { "x-department-id": scope.departmentId }, signal: controller.signal
    }).then(async response => {
      if (!response.ok) throw new Error();
      const rows: Row[] = await response.json();
      if (!Array.isArray(rows)) throw new Error();
      if (!controller.signal.aborted) setResult({ scope, rows });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ scope, rows: null });
    });
    return () => controller.abort();
  }, [scope]);
  const rows = result?.scope === scope ? result.rows : undefined;
  const ids = useMemo(() => !departmentId || !mode ? undefined :
    new Set(rows?.filter(row => row.reviewed === (mode === "reviewed")).map(row => row.id)), [departmentId, mode, rows]);
  const [title, all, pending, reviewed, loading, retry] = labels[getActiveLanguage()];
  const control = departmentId && <>
    <label className="event-role-category-filter">{title}
      <select value={mode} onChange={event => {
        setMode(event.target.value);
        if (event.target.value) showAllDates();
      }}>
        <option value="">{all}</option>
        <option value="pending">{pending}</option>
        <option value="reviewed">{reviewed}</option>
      </select>
    </label>
    {mode && rows === undefined && <span role="status">{loading}</span>}
    {mode && rows === null && <button type="button" onClick={refresh}>{retry}</button>}
  </>;
  return { ids, control, refresh, active: Boolean(mode), clear: () => setMode("") };
}
