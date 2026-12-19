import { useEffect, useRef, useState } from "react";
import { formatUserDate } from "../../date-format";
import { getActiveLanguage } from "../../i18n";

export type ReviewEvent = { id: string; title: string; date: string; time: string; unmatched: number };
type Page = { reviewEvents?: ReviewEvent[]; reviewTotal?: number };
const labels = {
  en: { previous: "Previous", next: "Next", error: "Could not load events. Try again.", events: "Events" },
  de: { previous: "Zurück", next: "Weiter", error: "Veranstaltungen konnten nicht geladen werden. Bitte erneut versuchen.", events: "Veranstaltungen" },
  fr: { previous: "Précédent", next: "Suivant", error: "Impossible de charger les événements. Réessayez.", events: "Événements" },
  it: { previous: "Indietro", next: "Avanti", error: "Impossibile caricare gli eventi. Riprova.", events: "Eventi" },
};

export function StaffingReviewEvents({ departmentId, initial, onOpenEvent, lastSyncAt, reload }: {
  departmentId: string; initial: Page; onOpenEvent?: (id: string) => void;
  lastSyncAt?: string | null; reload: () => Promise<void>;
}) {
  const t = labels[getActiveLanguage()];
  const [current, setCurrent] = useState<{ page: number; data: Page }>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const data = current?.data ?? initial;
  const events = data.reviewEvents ?? [];
  const total = data.reviewTotal ?? events.length;
  const page = current?.page ?? 1;
  const start = (page - 1) * 50;
  async function move(target: number) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const response = await fetch("/api/modules/sync/churchtools?reviewPage=" + target, {
        headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const result = await response.json() as { staffing?: Page; lastSyncAt?: string | null };
      if (controller.signal.aborted) return;
      if (result.lastSyncAt !== lastSyncAt || !result.staffing?.reviewEvents?.length) {
        setCurrent(undefined);
        await reload();
        return;
      }
      setCurrent({ page: target, data: result.staffing });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  if (!events.length) return null;
  return <details>
    <summary>{t.events} · {start + 1}–{start + events.length} / {total}</summary>
    {(page > 1 || total > 50) && <div className="form-actions">
      <button type="button" className="button button-secondary" disabled={loading || page === 1} onClick={() => void move(page - 1)}>{t.previous}</button>
      <button type="button" className="button button-secondary" disabled={loading || start + events.length >= total} onClick={() => void move(page + 1)}>{t.next}</button>
    </div>}
    {failed && <p role="alert">{t.error}</p>}
    <ul aria-busy={loading}>{events.map(event => {
      const label = <span data-no-translate>{formatUserDate(event.date)} {event.time} · {event.title} ({event.unmatched})</span>;
      return <li key={event.id}>{onOpenEvent ? <button className="button button-secondary" type="button"
        onClick={() => onOpenEvent(event.id)}>{label}</button> : label}</li>;
    })}</ul>
  </details>;
}
