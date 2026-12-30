import { useState } from "react";
import { isPastorServiceRole, type Contact, type ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { printAgendaView } from "../../print-agenda-view";
import { downloadServiceCsv } from "../../service-exports";
import { customDutyKey, teamCoverage, partialTeamIssues, pendingTeamPositions, churchToolsTeamIssues, serviceTeamChecks, type MissingTeamReason, type ReviewTeam } from "../../staffing-directory";

export function ServiceTeamReview({ contacts, onDraft, cover, partial, pending, focus, events, directory, openEvent, openSlot, marked, mark }: {
  contacts: Contact[];
  onDraft?: (slots: { event: ServiceEvent; index: number }[]) => void;
  cover?: boolean;
  partial: boolean;
  pending: false | "mixed" | "unconfirmed";
  focus?: ReviewTeam;
  marked: ReadonlySet<string>;
  mark: (ids: string[]) => void;
  events: readonly ServiceEvent[];
  directory: ReadonlyMap<string, string>;
  openEvent: (event: ServiceEvent) => void;
  openSlot: (event: ServiceEvent, index: number) => void;
}) {
  const [missingTitle, date, time, service, pastor, audio, video, music, host] = {
    en: ["Teams without visible assignments", "Date", "Time", "Service", "Pastor or preacher", "Audio", "Video or projection", "Music", "Host"],
    de: ["Teams ohne sichtbare Einteilung", "Datum", "Zeit", "Gottesdienst", "Pastor oder Predigt", "Ton", "Video oder Projektion", "Musik", "Moderation"],
    fr: ["Équipes sans affectation visible", "Date", "Heure", "Culte", "Pasteur ou prédicateur", "Son", "Vidéo ou projection", "Musique", "Présidence"],
    it: ["Squadre senza incarichi visibili", "Data", "Ora", "Culto", "Pastore o predicatore", "Audio", "Video o proiezione", "Musica", "Conduzione"]
  }[getActiveLanguage()];
  type TeamKey = ReviewTeam | ReturnType<typeof customDutyKey>;
  const standardChecks: readonly ReviewTeam[] = focus ? [focus] : serviceTeamChecks;
  const customLabels = new Map<ReturnType<typeof customDutyKey>, string>();
  const [pastorOnly, preacherOnly] = {
    en: ["Pastor", "Preacher"], de: ["Pastor", "Prediger"], fr: ["Pasteur", "Prédicateur"], it: ["Pastore", "Predicatore"]
  }[getActiveLanguage()];
  const labels: Record<TeamKey, string> = { missingPastor: pastorOnly, missingPreacher: preacherOnly, missingPreaching: pastor, missingAudio: audio, missingVideo: video, missingMusic: music, missingModeration: host };
  const [why, absent, vacant, declined, hidden, unknown] = {
    en: ["Reason", "No matching role", "Vacant", "Declined", "Name hidden", "Name unavailable"],
    de: ["Grund", "Kein passender Dienst", "Offen", "Abgesagt", "Name verborgen", "Name nicht verfügbar"],
    fr: ["Motif", "Aucun rôle correspondant", "Vacant", "Refusé", "Nom masqué", "Nom indisponible"],
    it: ["Motivo", "Nessun ruolo corrispondente", "Vacante", "Rifiutato", "Nome nascosto", "Nome non disponibile"]
  }[getActiveLanguage()];
  const reasons = { absent, vacant, declined, hidden, unknown };
  const [printBlocked, setPrintBlocked] = useState(false);
  const [printLabel, blockedLabel] = {
    en: ["Print team review", "Allow pop-ups to print the team review."],
    de: ["Teamübersicht drucken", "Erlaube Pop-ups, um die Teamübersicht zu drucken."],
    fr: ["Imprimer le bilan des équipes", "Autorisez les fenêtres contextuelles pour imprimer le bilan des équipes."],
    it: ["Stampa il riepilogo delle squadre", "Consenti le finestre pop-up per stampare il riepilogo delle squadre."]
  }[getActiveLanguage()];
  const [teams, setTeams] = useState<TeamKey[]>([]);
  const [missingPrompt, resetTeams, noMatches] = {
    en: ["Show services missing every checked team", "Clear team filters", "No services match these team filters."],
    de: ["Gottesdienste anzeigen, bei denen alle ausgewählten Teams fehlen", "Teamfilter zurücksetzen", "Keine Gottesdienste entsprechen diesen Teamfiltern."],
    fr: ["Afficher les cultes où toutes les équipes cochées manquent", "Effacer les filtres d’équipe", "Aucun culte ne correspond à ces filtres."],
    it: ["Mostra i culti in cui mancano tutte le squadre selezionate", "Azzera filtri squadra", "Nessun culto corrisponde ai filtri."]
  }[getActiveLanguage()];
  const [waiting, pendingPrompt, waitingDetail] = {
    en: ["Teams with pending requests and no visible confirmation", "Require pending requests for every checked team", "Awaiting confirmation"],
    de: ["Teams mit offenen Anfragen ohne sichtbare Zusage", "Offene Anfragen für jedes markierte Team voraussetzen", "Zusage ausstehend"],
    fr: ["Équipes avec demandes en attente sans confirmation visible", "Exiger une demande en attente pour chaque équipe cochée", "En attente de confirmation"],
    it: ["Squadre con richieste in sospeso senza conferma visibile", "Richiedi una domanda in sospeso per ogni squadra selezionata", "In attesa di conferma"]
  }[getActiveLanguage()];
  const [partialTitle, partialPrompt] = {
    en: ["Partially staffed teams", "Require an assignment and a vacancy or decline in each checked team"],
    de: ["Teilweise besetzte Teams", "Pro gewähltem Team eine Einteilung und einen offenen oder abgelehnten Dienst verlangen"],
    fr: ["Équipes partiellement pourvues", "Exiger une affectation et un poste vacant ou refusé dans chaque équipe cochée"],
    it: ["Squadre parzialmente coperte", "Richiedi un incarico assegnato e uno libero o rifiutato in ogni squadra selezionata"]
  }[getActiveLanguage()];
  const mixed = {
    en: "Teams with confirmed and pending replies", de: "Teams mit Zusagen und offenen Anfragen",
    fr: "Équipes avec confirmations et réponses en attente", it: "Squadre con conferme e risposte in sospeso"
  }[getActiveLanguage()];
  const [showExcluded, setShowExcluded] = useState(false);
  const reviewContacts = Boolean(pending && onDraft);
  const excludedOnly = reviewContacts && showExcluded;
  const excludedLabel = {
    en: "Without a visible active contact", de: "Ohne sichtbaren aktiven Kontakt",
    fr: "Sans contact actif visible", it: "Senza contatto attivo visibile"
  }[getActiveLanguage()];
  const activeContacts = new Set(reviewContacts ? contacts.filter(person => !person.archivedAt).map(person => person.id) : []);
  function linked(event: ServiceEvent, index: number) {
    const id = event.positions?.[index]?.contactId;
    return Boolean(id && activeContacts.has(id));
  }
  const coverTitle = {
    en: "Vacant and declined duties", de: "Offene und abgelehnte Dienste",
    fr: "Postes vacants et refusés", it: "Incarichi vacanti e rifiutati"
  }[getActiveLanguage()];
  const title = (cover ? coverTitle : pending === "mixed" ? mixed : partial ? partialTitle : pending ? waiting : missingTitle) + (focus ? " · " + labels[focus] : "") + (excludedOnly ? " · " + excludedLabel : "");
  const [matchAny, setMatchAny] = useState(false);
  const anyTeamLabel = {
    en: "Match at least one selected team", de: "Mindestens ein ausgewähltes Team berücksichtigen",
    fr: "Inclure les cultes correspondant à au moins une équipe cochée", it: "Includi i culti con almeno una squadra selezionata"
  }[getActiveLanguage()];
  const anySelected = matchAny && teams.length > 1;
  const teamPrompt = anySelected || cover ? title : partial ? partialPrompt : pending ? pendingPrompt : missingPrompt;
  const [reason, setReason] = useState<MissingTeamReason | "">("");
  const [all, markMatches, none] = {
    en: ["All reasons", "Mark matching services", "No services match this reason."],
    de: ["Alle Gründe", "Passende Gottesdienste markieren", "Keine Gottesdienste mit diesem Grund."],
    fr: ["Tous les motifs", "Sélectionner les cultes correspondants", "Aucun culte pour ce motif."],
    it: ["Tutti i motivi", "Seleziona i culti corrispondenti", "Nessun culto per questo motivo."]
  }[getActiveLanguage()];
  const entries = events.map(event => ({
    event, start: event.isAllDay ? "" : event.startTime,
    missing: standardChecks.flatMap<{ team: TeamKey; issues: MissingTeamReason[]; detail: string;
      slots: { index?: number; reason?: MissingTeamReason }[] }>(team => {
      const slots: { index?: number; reason?: MissingTeamReason }[] = pending
        ? pendingTeamPositions(event, team, directory, isPastorServiceRole, pending).map(index => ({ index }))
        : (cover ? teamCoverage : partial ? partialTeamIssues : churchToolsTeamIssues)(event, team, directory, isPastorServiceRole);
      const issues = [...new Set(slots.flatMap(slot => slot.reason ? [slot.reason] : []))];
      const detail = labels[team] + " (" + (pending ? waitingDetail : reason ? reasons[reason] : issues.map(key => reasons[key]).join(", ")) + ")";
      return slots.length ? [{ team, issues, detail, slots }] : [];
    })
  }));
  for (const row of entries) {
    if (!focus && (cover || partial || pending)) {
      const groups = new Map<ReturnType<typeof customDutyKey>, { index: number; reason?: MissingTeamReason }[]>();
      const duties = pending
        ? pendingTeamPositions(row.event, "custom", directory, isPastorServiceRole, pending).map(index => ({ index }))
        : teamCoverage(row.event, "custom", directory, isPastorServiceRole, partial);
      for (const gap of duties) {
        const slot = row.event.positions![gap.index];
        const key = customDutyKey(slot);
        customLabels.set(key, [slot.category?.trim(), slot.name.trim()].filter(Boolean).join(" · "));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(gap);
      }
      for (const [team, slots] of groups) {
        const issues = [...new Set(slots.flatMap(slot => slot.reason ? [slot.reason] : []))];
        labels[team] = customLabels.get(team)!;
        const detail = labels[team] + " (" + (pending ? waitingDetail : reason ? reasons[reason] : issues.map(key => reasons[key]).join(", ")) + ")";
        row.missing.push({ team, issues, detail, slots });
      }
    }
  }
  const checks = [...standardChecks, ...customLabels.keys()];
  function matches(row: typeof entries[number], issue: MissingTeamReason | "") {
    return row.missing.filter(item => (!issue || item.issues.includes(issue)) && (!teams.length || teams.includes(item.team)));
  }
  const minimum = anySelected ? 1 : Math.max(1, teams.length);
  const matchingRows = entries.map(row => ({ ...row, missing: matches(row, reason) })).filter(row => row.missing.length >= minimum);
  const rows = excludedOnly ? matchingRows.map(row => ({ ...row, missing: row.missing.map(item => ({
    ...item, slots: item.slots.filter(slot => slot.index !== undefined && !linked(row.event, slot.index))
  })).filter(item => item.slots.length) })).filter(row => row.missing.length >= minimum) : matchingRows;
  const positionColumn = { en: "Matching positions", de: "Passende Dienste", fr: "Postes correspondants", it: "Incarichi corrispondenti" }[getActiveLanguage()];
  function positionLinks(event: ServiceEvent, missing: typeof entries[number]["missing"]) {
    const indexes = new Set(missing.flatMap(item => item.slots.flatMap(slot =>
      slot.index !== undefined && (!reason || reason === slot.reason) ? [slot.index] : [])));
    return [...indexes].map(index => {
      const slot = event.positions![index];
      return { index, label: [slot.category, slot.name, "#" + (index + 1)].filter(Boolean).join(" · ") };
    });
  }
  const columns = [date, time, service, title, why, positionColumn];
  function reportRows() {
    return rows.map(({ event, start, missing }) => [
      event.eventDate, start, event.title, missing.map(item => labels[item.team]).join(", "),
      missing.map(item => item.detail).join(" · "), positionLinks(event, missing).map(link => link.label).join(" / ")
    ]);
  }
  function printReview() {
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const column of columns) {
      const cell = document.createElement("th");
      cell.textContent = column;
      header.append(cell);
    }
    const body = table.createTBody();
    for (const fields of reportRows()) {
      const line = body.insertRow();
      for (const field of fields) line.insertCell().textContent = field;
    }
    const context = [anySelected && anyTeamLabel, teams.map(team => labels[team]).join(", "), reason && reasons[reason]].filter(Boolean).join(" · ");
    setPrintBlocked(!printAgendaView(table, title + " (" + rows.length + ")", context));
  }
  const draftSlots = pending && onDraft ? rows.flatMap(({ event, missing }) =>
    positionLinks(event, missing).flatMap(({ index }) => linked(event, index) ? [{ event, index }] : [])) : [];
  const eligible = new Set(draftSlots.map(slot => slot.event.id));
  const markedDates = [...eligible].filter(id => marked.has(id));
  // Freeze the initial selection too, so refreshing a roster cannot add recipients.
  const revisions = new Map<string, string[]>();
  for (const { event, index } of draftSlots) {
    const role = event.positions![index];
    const parts = revisions.get(event.id) ?? [];
    parts.push(JSON.stringify([event.eventDate, event.startTime, event.endTime, event.isAllDay, index,
      role.contactId, role.name, role.category, role.staffingRoleId]));
    revisions.set(event.id, parts);
  }
  const revision = (id: string) => JSON.stringify(revisions.get(id));
  const snapshot = (ids: Iterable<string>) => new Map(Array.from(ids, id => [id, revision(id)] as const));
  const [draftSelection, setDraftSelection] = useState(() => snapshot(eligible.size <= 10 ? eligible : []));
  const [omitted, setOmitted] = useState(new Map<string, Set<number>>());
  if (!entries.some(row => row.missing.length)) return null;
  function selectDates(ids: Iterable<string>) {
    const next = snapshot(ids);
    setDraftSelection(next);
    setOmitted(current => new Map([...current].filter(([id]) =>
      next.has(id) && next.get(id) === draftSelection.get(id))));
  }
  function changeTeamScope(next: TeamKey[], any: boolean) {
    setTeams(next);
    setMatchAny(next.length > 1 && any);
    // A broader filter can bring previously hidden draft recipients back into view.
    selectDates([]);
  }
  const changedDates = new Set([...eligible].filter(id => draftSelection.has(id) && draftSelection.get(id) !== revision(id)));
  const selectedDates = new Set([...eligible].filter(id => draftSelection.has(id) && !changedDates.has(id)));
  const changedLabel = {
    en: "Matching duties changed. Review this service before selecting it again.",
    de: "Passende Dienste geändert. Prüfe diesen Gottesdienst vor der erneuten Auswahl.",
    fr: "Les affectations ont changé. Vérifiez ce culte avant de le sélectionner à nouveau.",
    it: "Gli incarichi sono cambiati. Verifica il culto prima di selezionarlo di nuovo."
  }[getActiveLanguage()];
  const selectedSlots = draftSlots.filter(slot => selectedDates.has(slot.event.id) && !omitted.get(slot.event.id)?.has(slot.index));
  function toggleDuty(id: string, index: number) {
    const skipped = new Set(omitted.get(id));
    if (skipped.has(index)) skipped.delete(index); else skipped.add(index);
    if (skipped.size === revisions.get(id)?.length) {
      selectDates([...selectedDates].filter(date => date !== id));
    } else {
      setOmitted(new Map(omitted).set(id, skipped));
    }
  }
  const dutyLabel = {
    en: "Include duty in draft", de: "Dienst in Entwurf aufnehmen",
    fr: "Inclure le service dans le brouillon", it: "Includi incarico nella bozza"
  }[getActiveLanguage()];
  const [include, useMarked, clearDates, allDates] = {
    en: ["Include in draft", "Use marked services", "Clear dates", "Use all dates"],
    de: ["In Entwurf aufnehmen", "Markierte Gottesdienste verwenden", "Auswahl löschen", "Alle Termine verwenden"],
    fr: ["Inclure dans le brouillon", "Utiliser les cultes sélectionnés", "Effacer les dates", "Toutes les dates"],
    it: ["Includi nella bozza", "Usa i culti selezionati", "Cancella date", "Tutte le date"]
  }[getActiveLanguage()];
  const draftCount = new Set(selectedSlots.map(({ event, index }) => event.positions![index].contactId)).size;
  const draftLabel = {
    en: "Draft email to linked volunteers", de: "E-Mail an verknüpfte Mitarbeitende vorbereiten",
    fr: "Préparer un e-mail aux bénévoles liés", it: "Prepara email per i volontari collegati"
  }[getActiveLanguage()];
  const unmarked = rows.map(row => row.event.id).filter(id => !marked.has(id));
  return <details className="event-schedule-disclosure service-team-review">
    <summary>{title} ({rows.length})</summary>
    <div className="stack">
      {reviewContacts && <label><input type="checkbox" className="team-review-excluded"
        checked={excludedOnly} onChange={event => setShowExcluded(event.target.checked)} />{excludedLabel}</label>}
      {!pending && <label>{why}<select value={reason} onChange={e => setReason(e.currentTarget.value as typeof reason)}>
        <option value="">{all} ({entries.filter(row => matches(row, "").length >= minimum).length})</option>
        {(Object.keys(reasons) as MissingTeamReason[]).map(key => {
          const count = entries.filter(row => matches(row, key).length >= minimum).length;
          return <option key={key} value={key} disabled={!count}>{reasons[key]} ({count})</option>;
        })}
      </select></label>}
      {!focus && <div className="event-tag-filter"><fieldset>
        <legend>{teamPrompt}</legend>
        {checks.map(team => <label key={team}>
          <input type="checkbox" checked={teams.includes(team)}
            onChange={() => changeTeamScope(teams.includes(team) ? teams.filter(key => key !== team) : [...teams, team], matchAny)} />
          {labels[team]}
        </label>)}
        {teams.length > 1 && <label>
          <input type="checkbox" checked={matchAny} onChange={event => changeTeamScope(teams, event.currentTarget.checked)} />
          {anyTeamLabel}
        </label>}
        {teams.length > 0 && <button type="button" className="button button-quiet" onClick={() => changeTeamScope([], false)}>{resetTeams}</button>}
      </fieldset></div>}
      {!rows.length && <p role="status">{teams.length || excludedOnly ? noMatches : none}</p>}
      <p>{checks.map(team => {
        const count = rows.filter(row => row.missing.some(item => item.team === team)).length;
        return count ? labels[team] + " (" + count + ")" : "";
      }).filter(Boolean).join(" · ")}</p>
      <button type="button" className="button button-secondary" disabled={!rows.length} onClick={() => downloadServiceCsv(cover ? "service-team-cover.csv" : pending === "mixed" ? "service-team-outstanding.csv" : partial ? "service-team-partial.csv" : pending ? "service-team-pending.csv" : "service-team-review.csv", [columns, ...reportRows()])}>{title} (CSV)</button>
      <button type="button" className="button button-secondary" disabled={!rows.length} onClick={printReview}>{printLabel}</button>
      {printBlocked && <p role="alert">{blockedLabel}</p>}
      <button type="button" className="button button-secondary" disabled={!unmarked.length}
        onClick={() => mark(unmarked)}>{markMatches} ({unmarked.length})</button>
      {onDraft && eligible.size > 0 && <div className="event-duty-quick-filters">
        {eligible.size > 10 && <p role="status">{translate("events.markedMailLimit")}</p>}
        <button type="button" className="button button-secondary team-review-email" disabled={!draftCount || selectedDates.size > 10}
          onClick={() => onDraft(selectedSlots)}>{draftLabel} ({draftCount})</button>
        <span aria-live="polite">{selectedDates.size}/10</span>
        {markedDates.length > 0 && <button type="button" className="button button-quiet team-review-marked"
          disabled={markedDates.length > 10} onClick={() => selectDates(markedDates)}>{useMarked} ({markedDates.length})</button>}
        {eligible.size <= 10 && <button type="button" className="button button-quiet"
          onClick={() => selectDates(eligible)}>{allDates}</button>}
        <button type="button" className="button button-quiet" onClick={() => selectDates([])}>{clearDates}</button>
      </div>}
      <ul>{rows.map(({ event, start, missing }) => <li key={event.id}>
        {changedDates.has(event.id) && <p role="status" className="team-review-changed">{changedLabel}</p>}
        {eligible.has(event.id) && <label><input type="checkbox" className="team-review-date"
          aria-label={[include, formatUserDate(event.eventDate), start, event.title].filter(Boolean).join(" · ")}
          checked={selectedDates.has(event.id)} disabled={selectedDates.size >= 10 && !selectedDates.has(event.id)}
          onChange={e => {
            const next = new Set(selectedDates);
            if (e.target.checked) next.add(event.id); else next.delete(event.id);
            selectDates(next);
          }} />{include}</label>}
        <button type="button" className="button button-quiet" data-no-translate onClick={() => openEvent(event)}>
          {[formatUserDate(event.eventDate), start, event.title].filter(Boolean).join(" · ")}
        </button>
        <span>{missing.map(item => item.detail).join(" · ")}</span>
        {positionLinks(event, missing).map(({ index, label }) =>
          <span key={index}>
          {selectedDates.has(event.id) && (revisions.get(event.id)?.length ?? 0) > 1 && linked(event, index) &&
            <label><input className="team-review-duty" type="checkbox"
              aria-label={[dutyLabel, formatUserDate(event.eventDate), start, event.title, label].filter(Boolean).join(" · ")}
              checked={!omitted.get(event.id)?.has(index)} onChange={() => toggleDuty(event.id, index)} />
              {dutyLabel}</label>}
          <button className="button button-quiet team-review-position" type="button"
            data-no-translate onClick={() => openSlot(event, index)}>{label}{reviewContacts && !linked(event, index) && " · " + excludedLabel}</button></span>)}
      </li>)}</ul>
    </div>
  </details>;
}
