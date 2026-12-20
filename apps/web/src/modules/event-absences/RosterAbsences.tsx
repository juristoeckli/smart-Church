import { useEffect, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";

type Conflict = { positionIndex: number; contactId: string; name: string; absent: boolean };
type Slot = { index: number; contactId?: string; name: string; assignee: string };

const labels = {
  en: ["Check absences", "Checking…", "No absence conflicts in visible duties.", "Review absences", "Could not check absences.", "Results incomplete or roster changed. Review absences."],
  de: ["Abwesenheiten prüfen", "Prüfung läuft…", "Keine Abwesenheitskonflikte bei sichtbaren Diensten.", "Abwesenheiten anzeigen", "Prüfung fehlgeschlagen.", "Ergebnisse unvollständig oder Dienstplan geändert. Abwesenheiten prüfen."],
  fr: ["Vérifier les absences", "Vérification…", "Aucun conflit d’absence pour les services visibles.", "Voir les absences", "Vérification impossible.", "Résultats incomplets ou planning modifié. Vérifiez les absences."],
  it: ["Controlla assenze", "Verifica…", "Nessun conflitto di assenza nei servizi visibili.", "Vedi assenze", "Verifica non riuscita.", "Risultati incompleti o turni modificati. Verifica le assenze."],
};

export function RosterAbsences({ departmentId, event, slots, openSlot, review }: {
  departmentId: string; event: ServiceEvent; slots: Slot[];
  openSlot: (event: ServiceEvent, index: number) => void;
  review: (event: ServiceEvent) => void;
}) {
  const [check, loading, clear, inspect, failed, incomplete] = labels[getActiveLanguage()];
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<{ indices: number[]; incomplete: boolean } | "error">();
  useEffect(() => {
    if (!revision) return;
    const controller = new AbortController();
    void fetch("/api/events/" + event.id + "/volunteer-conflicts", {
      signal: controller.signal, headers: { "x-department-id": departmentId },
    }).then(async response => {
      if (!response.ok) throw Error();
      const data = await response.json();
      const rows: Conflict[] = data.conflicts;
      if (!Array.isArray(rows)) throw Error();
      if (event.rosterRevision && data.rosterRevision !== event.rosterRevision) {
        if (!controller.signal.aborted) setResult({ indices: [], incomplete: true });
        return;
      }
      const indices = new Set<number>();
      let partial = data.incomplete !== false || data.unverified === true;
      for (const row of rows) {
        if (row.absent === false) continue;
        const index = row.positionIndex;
        const position = event.positions?.[index];
        if (row.absent !== true || !Number.isSafeInteger(index) || !position || !row.contactId ||
            row.contactId !== position.contactId || row.name !== position.name) {
          partial = true;
          continue;
        }
        if ((position.responseStatus ?? position.sourceResponseStatus) !== "declined") indices.add(index);
      }
      if (!controller.signal.aborted) setResult({ indices: [...indices], incomplete: partial });
    }).catch(() => { if (!controller.signal.aborted) setResult("error"); });
    return () => controller.abort();
  }, [departmentId, event, revision]);

  if (event.cancelledAt || !slots.some(slot => slot.contactId)) return null;
  const busy = revision > 0 && !result;
  const affected = result && result !== "error" ? slots.filter(slot => slot.contactId && result.indices.includes(slot.index)) : [];
  return <div className="roster-absences">
    <button type="button" className="staffing-person-link" disabled={busy} onClick={() => refresh(value => value + 1)}>
      {busy ? loading : check}
    </button>
    {result === "error" ? <small role="alert">{failed}</small> : result && <>
      {result.incomplete ? <small role="status">{incomplete}</small> : !affected.length && <small role="status">{clear}</small>}
      {affected.map(slot => <small key={slot.index}><button type="button" className="staffing-person-link" data-no-translate
        onClick={() => openSlot(event, slot.index)}>{slot.name} · {slot.assignee} · #{slot.index + 1}</button></small>)}
      <button type="button" className="button button-secondary" onClick={() => review(event)}>{inspect} ({affected.length})</button>
    </>}
  </div>;
}
