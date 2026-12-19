import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";

export const staffAbsenceLabels = {
  en: { title: "Staff absences", open: "Open absences", empty: "No staff absences in the next 14 days.", previous: "Previous", next: "Next" },
  de: { title: "Abwesenheiten der Mitarbeitenden", open: "Abwesenheiten öffnen", empty: "Keine Abwesenheiten in den nächsten 14 Tagen.", previous: "Zurück", next: "Weiter" },
  fr: { title: "Absences des collaborateurs", open: "Ouvrir les absences", empty: "Aucune absence dans les 14 prochains jours.", previous: "Précédent", next: "Suivant" },
  it: { title: "Assenze dei collaboratori", open: "Apri assenze", empty: "Nessuna assenza nei prossimi 14 giorni.", previous: "Precedente", next: "Successiva" },
};
type Absences = {
  from: string; through: string; hasMore: boolean;
  rows: Array<{ displayName: string; startsOn: string; endsOn: string }>;
};
type Props = {departmentId: string; openAbsences: () => void};

export function HomeStaffAbsences(props: Props) {
  return <ScopedAbsences key={props.departmentId} {...props} />;
}

function ScopedAbsences({ departmentId, openAbsences }: Props) {
  const t = staffAbsenceLabels[getActiveLanguage()];
  const [page,setPage] = useState(1);
  const [result,setResult] = useState<Absences | null>(null);
  const [loading,setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetch("/api/modules/event-absences/home?page="+page, {
      headers: {"x-department-id": departmentId}, cache:"no-store", signal: controller.signal,
    }).then(async response => {
      const data = response.ok ? await response.json() as Absences : null;
      if (controller.signal.aborted) return;
      if (data && !data.rows.length && page > 1) { setPage(1); return; }
      setResult(data);
      setLoading(false);
    }).catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  },[departmentId,page]);
  if (!result) return null;
  return <section className="directory-card community-upcoming-card" aria-label={t.title} aria-busy={loading}>
    <div className="directory-heading">
      <div><h2>{t.title}</h2><p>{formatUserDate(result.from)} – {formatUserDate(result.through)}</p></div>
      <button className="button button-secondary" type="button" onClick={openAbsences}>{t.open} <ArrowRight size={14}/></button>
    </div>
    {result.rows.length ? <div className="community-upcoming-list">
      {result.rows.map(({displayName,startsOn,endsOn},index) =>
        <div className="community-upcoming-item" key={index}>
          <span className="community-upcoming-date">{formatUserDate(startsOn)}{startsOn !== endsOn && " – "+formatUserDate(endsOn)}</span>
          <strong data-no-translate>{displayName}</strong>
        </div>)}
    </div> : <p className="community-empty">{t.empty}</p>}
    {(page>1 || result.hasMore) && <div className="module-toolbar">
      <button type="button" disabled={loading || page===1} onClick={() => setPage(page-1)}>{t.previous}</button>
      <span aria-live="polite">{page}</span>
      <button type="button" disabled={loading || !result.hasMore} onClick={() => setPage(page+1)}>{t.next}</button>
    </div>}
  </section>;
}
