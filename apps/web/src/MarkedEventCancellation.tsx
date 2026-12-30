import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { staffingAssignment } from "./staffing-directory";
import { formatUserDate } from "./date-format";

const labels = {
  en: ["Cancel marked events", "Only the checked dates will be cancelled. The reason is included in cancellation notices.", "Skipped imported or already cancelled events", "Cancellation reason", "Confirm cancellation", "Select at most 50 eligible events.", "Could not cancel the events. Refresh the schedule before trying again."],
  de: ["Markierte Anlässe absagen", "Nur die angekreuzten Termine werden abgesagt. Der Grund steht in den Absagen.", "Importierte oder bereits abgesagte Anlässe übersprungen", "Grund der Absage", "Absage bestätigen", "Höchstens 50 mögliche Anlässe auswählen.", "Absage fehlgeschlagen. Bitte den Plan aktualisieren und erneut versuchen."],
  fr: ["Annuler les événements sélectionnés", "Seules les dates cochées seront annulées. Le motif figurera dans les notifications.", "Événements importés ou déjà annulés ignorés", "Motif", "Confirmer l’annulation", "Sélectionnez au maximum 50 événements admissibles.", "Échec de l’annulation. Actualisez le calendrier avant de réessayer."],
  it: ["Annulla eventi selezionati", "Saranno annullate solo le date selezionate. Il motivo sarà incluso negli avvisi.", "Eventi importati o già annullati ignorati", "Motivo", "Conferma annullamento", "Seleziona al massimo 50 eventi idonei.", "Annullamento non riuscito. Aggiorna il calendario prima di riprovare."],
};

type Target = Pick<ServiceEvent, "id" | "title" | "eventDate" | "startTime" | "rosterRevision" | "registrationCount" | "registrationWaitlistCount">;

export function waitingLabel() {
  return { en: "Waiting list", de: "Warteliste", fr: "Liste d’attente", it: "Lista d’attesa" }[getActiveLanguage()];
}

function cancellationSnapshot(events: ServiceEvent[]): Target[] {
  return events.map(({ id, title, eventDate, startTime, rosterRevision, registrationCount, registrationWaitlistCount }) =>
    ({ id, title, eventDate, startTime, rosterRevision, registrationCount: registrationCount ?? 0, registrationWaitlistCount: registrationWaitlistCount ?? 0 }))
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime));
}

export function MarkedEventCancellation({ events, directory, swaps, visibleIds, departmentId, csrfToken, onCancelled, reload }: {
  reload: (onLoaded: (events: ServiceEvent[]) => void) => Promise<void>;
  directory: ReadonlyMap<string, string>;
  swaps: readonly { id: string; event_id: string; target_event_id: string; status: string }[];
  visibleIds: readonly string[];
  events: ServiceEvent[]; departmentId: string; csrfToken: string;
  onCancelled: (ids: string[], cancelledAt: string, reason: string) => void;
}) {
  const [preview, setPreview] = useState<Target[]>([]);
  const [checked, setChecked] = useState(new Set<string>());
  const visible = new Set(visibleIds);
  const selected = preview.filter(item => checked.has(item.id));
  const [stale, setStale] = useState(false);
  const [changed, setChanged] = useState(new Set<string>());
  const invalid = stale || selected.length < 2 || selected.length > 50;
  const [outside, minimum] = {
    en: ["Outside current filters", "Check at least two dates."],
    de: ["Ausserhalb der aktuellen Filter", "Mindestens zwei Termine auswählen."],
    fr: ["Hors des filtres actuels", "Cochez au moins deux dates."],
    it: ["Fuori dai filtri attuali", "Seleziona almeno due date."],
  }[getActiveLanguage()];
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => { if (preview.length) dialog.current?.showModal(); }, [preview]);
  const eligible = events.filter(event => !event.cancelledAt && !event.importedFrom);
  const [title, warning, skipped, reasonLabel, confirm, limit, failure] = labels[getActiveLanguage()];
  if (!preview.length && eligible.length < 2) return null;

  const [, , swapLabel, omit] = cancellationLabels();
  const affected = preview.length ? eligible.filter(event => checked.has(event.id)) : [];
  const pending = preview.length ? swaps.filter(swap => swap.status === "pending" &&
    (checked.has(swap.event_id) || checked.has(swap.target_event_id))) : [];
  const swapDates = new Set(pending.flatMap(swap => [swap.event_id, swap.target_event_id]).filter(id => checked.has(id)));
  const [registered, omitRegistered] = {
    en: ["Active registrations", "Uncheck dates with registrations"],
    de: ["Aktive Anmeldungen", "Termine mit Anmeldungen abwählen"],
    fr: ["Inscriptions actives", "Décocher les dates avec inscriptions"],
    it: ["Iscrizioni attive", "Deseleziona date con iscrizioni"],
  }[getActiveLanguage()];
  const waitingDates = selected.filter(item => item.registrationWaitlistCount);
  const totalWaiting = waitingDates.reduce((sum, item) => sum + (item.registrationWaitlistCount ?? 0), 0);
  const registeredDates = selected.filter(item => (item.registrationCount ?? 0) > 0);
  const totalRegistered = registeredDates.reduce((sum, item) => sum + (item.registrationCount ?? 0), 0);
  async function refreshReview() {
    if (busy || !stale) return;
    setBusy(true);
    try {
      await reload(latest => {
        if (!active.current) return;
        const previous = new Map(preview.map(item => [item.id, JSON.stringify(item)]));
        const updated = cancellationSnapshot(latest.filter(item => previous.has(item.id) && !item.importedFrom && !item.cancelledAt));
        const modified = new Set(updated.filter(item => previous.get(item.id) !== JSON.stringify(item)).map(item => item.id));
        setChecked(new Set(updated.filter(item => checked.has(item.id) && !modified.has(item.id)).map(item => item.id)));
        setChanged(modified);
        setPreview(updated);
        setStale(false);
        setError("");
      });
    } catch {
      setError(failure);
    } finally { setBusy(false); }
  }
  async function submit() {
    if (busy || !reason.trim() || invalid) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/events/" + encodeURIComponent(selected[0].id) + "/cancel", {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ reason: reason.trim(), scope: "selected", selectedEvents: selected }),
      });
      const result = await response.json();
      if (response.status === 409) setStale(true);
      if (!response.ok) throw new Error(result.error || failure);
      if (!result.cancelled || !result.cancelledAt || !Array.isArray(result.cancelledEventIds)
        || result.cancelledEventIds.length !== selected.length || !selected.every(item => result.cancelledEventIds.includes(item.id))) throw new Error(failure);
      if (!active.current) return;
      dialog.current?.close();
      onCancelled(result.cancelledEventIds, result.cancelledAt, reason.trim());
    } catch (cause) {
      setError(cause instanceof Error && cause.name !== "SyntaxError" ? cause.message : failure);
    } finally { setBusy(false); }
  }

  return <>
    <button type="button" className="button button-secondary" onClick={() => {
      setError("");
      setReason("");
      setChecked(new Set(eligible.filter(item => visible.has(item.id)).map(item => item.id)));
      setStale(false);
      setChanged(new Set());
      setPreview(cancellationSnapshot(eligible));
    }}>{title} ({eligible.length})</button>
    {preview.length > 0 && <dialog ref={dialog} className="modal" aria-labelledby="marked-cancel-title"
      onCancel={event => { if (busy) event.preventDefault(); }} onClose={() => setPreview([])}>
      <h2 id="marked-cancel-title">{title} ({selected.length}/{preview.length})</h2>
      <p>{warning}</p>
      {events.length > preview.length && <p>{skipped} · {events.length - preview.length}</p>}
      <ol style={{ maxHeight: "32vh", overflowY: "auto" }}>{preview.map(item => <li key={item.id}>
        <label><input type="checkbox" disabled={busy} checked={checked.has(item.id)} onChange={event => {
          const next = new Set(checked);
          if (event.currentTarget.checked) next.add(item.id);
          else next.delete(item.id);
          setChecked(next);
          setError("");
        }} />
          <span data-no-translate>{formatUserDate(item.eventDate)} · {item.startTime} · {item.title}</span>
          {changed.has(item.id) && <strong className="cancel-date-changed"> · {{
            en:"Changed since review", de:"Seit der Prüfung geändert", fr:"Modifié depuis la vérification", it:"Modificato dopo la verifica"
          }[getActiveLanguage()]}</strong>}
          {Boolean(item.registrationWaitlistCount) && <strong> · {waitingLabel()} ({item.registrationWaitlistCount})</strong>}
          {Boolean(item.registrationCount) && <strong> · {registered} ({item.registrationCount})</strong>}
          {swapDates.has(item.id) && <strong> · {swapLabel}</strong>}
          {!visible.has(item.id) && <strong> · {outside}</strong>}
        </label>
      </li>)}</ol>
      {waitingDates.length > 0 && <div className="cancellation-waiting">
        <p role="status">{waitingLabel()} ({totalWaiting})</p>
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => {
          setChecked(new Set(selected.filter(item => !item.registrationWaitlistCount).map(item => item.id)));
          setError("");
        }}>{{en:"Uncheck dates with people waiting", de:"Termine mit Wartenden abwählen",
          fr:"Décocher les dates avec des personnes en attente", it:"Deseleziona date con persone in attesa"}[getActiveLanguage()]} ({waitingDates.length})</button>
      </div>}
      {registeredDates.length > 0 && <div className="cancellation-registrations">
        <p role="status">{registered} ({totalRegistered})</p>
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => {
          setChecked(new Set(selected.filter(item => !item.registrationCount).map(item => item.id)));
          setError("");
        }}>{omitRegistered} ({registeredDates.length})</button>
      </div>}
      <CancellationImpact affected={affected} directory={directory} swaps={swaps} />
      {swapDates.size > 0 && <button type="button" className="button button-secondary" disabled={busy}
        onClick={() => { setChecked(new Set([...checked].filter(id => !swapDates.has(id)))); setError(""); }}>
        {omit} ({swapDates.size})
      </button>}
      {stale && <button className="button button-secondary cancel-review-refresh" type="button" disabled={busy}
        onClick={() => void refreshReview()}>{{
          en:"Reload and review dates", de:"Termine neu laden und prüfen", fr:"Recharger et vérifier les dates", it:"Ricarica e verifica le date"
        }[getActiveLanguage()]}</button>}
      {!stale && invalid && <p role="status">{selected.length < 2 ? minimum : limit}</p>}
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label>{reasonLabel}<textarea required maxLength={1000} rows={3} disabled={busy} value={reason} onChange={event => setReason(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => { dialog.current?.close(); setPreview([]); }}>{translate("events.close")}</button>
          <button className="button button-primary" type="submit" disabled={busy || invalid || !reason.trim()}>{confirm} ({selected.length})</button>
        </div>
      </form>
    </dialog>}
  </>;
}

function cancellationLabels() {
  return {
    en: ["Visible assignments", "Linked volunteers", "Visible pending swaps", "Uncheck dates with pending swaps", "This is a roster preview. Notice recipients may differ."],
    de: ["Sichtbare Dienste", "Verknüpfte Mitarbeitende", "Sichtbare offene Tauschanfragen", "Termine mit offenen Tauschanfragen abwählen", "Dienstplanvorschau. Die Empfänger der Nachricht können abweichen."],
    fr: ["Affectations visibles", "Bénévoles liés", "Échanges en attente visibles", "Décocher les dates avec échanges en attente", "Aperçu du planning. Les destinataires peuvent différer."],
    it: ["Incarichi visibili", "Volontari collegati", "Scambi in sospeso visibili", "Deseleziona date con scambi in sospeso", "Anteprima dei turni. I destinatari possono essere diversi."],
  }[getActiveLanguage()];
}

export function CancellationImpact({ affected, directory, swaps }: {
  affected: ServiceEvent[]; directory: ReadonlyMap<string, string>;
  swaps: readonly { id: string; event_id: string; target_event_id: string; status: string }[];
}) {
  const [impact, linked, swapLabel, , hint] = cancellationLabels();
  const ids = new Set(affected.map(event => event.id));
  const pending = swaps.filter(swap => swap.status === "pending" && (ids.has(swap.event_id) || ids.has(swap.target_event_id)));
  const duties = affected.flatMap(event => (event.positions ?? []).flatMap(position => {
    if (!position.name.trim()) return [];
    const assignment = staffingAssignment(position, directory);
    return assignment.assignee && assignment.status !== "Declined"
      ? [{ event, role: position.name, ...assignment }] : [];
  }));
  const volunteers = new Set(duties.flatMap(duty => duty.contactId ? [duty.contactId] : []));
  return (<details className="cancellation-impact">
        <summary>{impact} ({duties.length}) · {linked} ({volunteers.size}){pending.length > 0 && <> · {swapLabel} ({new Set(pending.map(swap => swap.id)).size})</>}</summary>
        <p>{hint}</p>
        <ul>{duties.map(({ event, role, assignee, status }, index) => <li key={index}>
          <span data-no-translate>{formatUserDate(event.eventDate)} · {event.title} · {role} · {assignee}</span>
          {status === "Confirmed" ? " · " + translate("events.accepted") : status === "Requested" ? " · " + translate("events.awaitingResponse") : ""}
        </li>)}</ul>
      </details>);
}
