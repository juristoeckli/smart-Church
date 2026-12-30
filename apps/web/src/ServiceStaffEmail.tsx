import { duplicateVolunteerLabels } from "./ServiceVolunteerOptions";
import { type Ref, useImperativeHandle, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Contact, ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { csvCell } from "./service-exports";
import { eventSearchTerms } from "./staffing-directory";

const reviewLabels = {
  en: ["Review selected recipients", "Remove", "Outside current filters"],
  de: ["Ausgewählte Empfänger prüfen", "Entfernen", "Außerhalb der aktuellen Filter"],
  fr: ["Vérifier les destinataires sélectionnés", "Retirer", "Hors des filtres actuels"],
  it: ["Verifica destinatari selezionati", "Rimuovi", "Fuori dai filtri attuali"],
};

const filterLabels = {
  en: ["Name, role, event or date", "Response", "All responses", "Confirmed", "Awaiting response", "No matching staff.", "Reset filters"],
  de: ["Name, Dienst, Veranstaltung oder Datum", "Antwort", "Alle Antworten", "Zugesagt", "Antwort ausstehend", "Keine passenden Mitarbeitenden.", "Filter zurücksetzen"],
  fr: ["Nom, rôle, événement ou date", "Réponse", "Toutes les réponses", "Confirmé", "En attente", "Aucun membre correspondant.", "Réinitialiser les filtres"],
  it: ["Nome, ruolo, evento o data", "Risposta", "Tutte le risposte", "Confermato", "In attesa", "Nessuna corrispondenza.", "Azzera filtri"],
};

type Preview = {
  sampleContactId?: string;
  staffDeliveries?: { contactId: string; eventIds?: string[];
    eventLinks?: { eventId: string; agenda: boolean; attachments: boolean; duties?: boolean; songCount?: number }[]; agendaLinkCount: number; attachmentLinkCount: number; songListCount: number }[];
  emailEligibleCount: number;
  emailConfigured: boolean;
  sampleEmail: { subject: string; text: string; html?: string };
  previewToken: string;
  agendaLinkCount?: number;
  attachmentLinkCount?: number;
  songListCount?: number;
};

const maxStaffRecipients = 100;

function staffAssignments(events: ServiceEvent[], matches?: (position: ServicePosition, event: ServiceEvent, index: number) => boolean) {
  return events.filter(event => !event.cancelledAt).flatMap(event => (event.positions ?? []).flatMap((role, index) =>
    (!matches || matches(role, event, index)) && role.contactId && (role.responseStatus ?? role.sourceResponseStatus) !== "declined" && ![role.assigneeName, role.guestAssigneeName, role.sourceAssigneeName, role.sourcePastorName]
      .some(name => name?.trim() === "Name hidden in ChurchTools" || name?.trim() === "Assigned in ChurchTools (name unavailable)")
      ? [{ event, index, contactId: role.contactId, name: role.name, response: role.responseStatus ?? role.sourceResponseStatus ?? "pending", category: role.category?.trim() ?? "" }] : []));
}

function canRemind(event: ServiceEvent, index: number) {
  const role = event.positions?.[index];
  return !!role && !event.importedFrom && !role.churchToolsManaged &&
    (role.responseStatus ?? role.sourceResponseStatus ?? "pending") === "pending";
}

export function pendingStaffIndexes(event: ServiceEvent, contacts: Contact[]) {
  const active = new Set(contacts.filter(person => !person.archivedAt).map(person => person.id));
  return new Set(staffAssignments([event]).filter(slot => canRemind(event, slot.index) && active.has(slot.contactId))
    .map(slot => slot.index));
}

function assignedStaffIds(events: ServiceEvent[]) {
  return new Set(staffAssignments(events).map(role => role.contactId));
}

export function canEmailAssignedStaff(events: ServiceEvent[], contacts: Contact[]) {
  const assigned = assignedStaffIds(events);
  return contacts.some(person => assigned.has(person.id) && !person.archivedAt);
}

const categoryKey = (category: string) => "role:" + category.normalize("NFC").toLowerCase();

function serviceLabels(events: ServiceEvent[]) {
  const groups = new Map<string, string[]>();
  for (const event of events) {
    const start = event.startTime?.slice(0, 5);
    const end = event.endTime?.slice(0, 5);
    const time = event.isAllDay ? translate("events.allDay") :
      start && end ? start + "–" + end + (end < start ? " (+1)" : "") : start;
    const label = [event.eventDate, event.title, time, event.location?.trim(), event.room?.trim()].filter(Boolean).join(" · ");
    const ids = groups.get(label) ?? [];
    ids.push(event.id);
    groups.set(label, ids);
  }
  const labels = new Map<string, string>();
  for (const [label, ids] of groups) {
    // Resolve identical display names independently of selection or API order.
    ids.sort().forEach((id, index) => labels.set(id, ids.length > 1 ? label + " · #" + (index + 1) : label));
  }
  return (event: ServiceEvent) => labels.get(event.id) ?? event.title;
}

export function ServiceStaffEmail({ reminderRef, event, events, contacts, departmentId, csrfToken, agendaRequestId, initialEventIds, rosterMatches, pendingOnly, dutyScope, fromEditor }: {
  reminderRef?: Ref<(slots: Set<number>) => void>;
  rosterMatches?: (position: ServicePosition, event: ServiceEvent, index: number) => boolean;
  pendingOnly?: boolean;
  dutyScope?: "pending" | "accepted" | "mixed";
  event: ServiceEvent; events: ServiceEvent[]; contacts: Contact[]; departmentId: string; csrfToken: string; agendaRequestId?: number; initialEventIds?: readonly string[]; fromEditor?: boolean;
}) {
  const [reminder, setReminder] = useState<{
    filters: string[]; slots: Set<string>; selected: string[]; dates: Map<string, string[]>; includeDuties: boolean;
  }>();
  const confirmedOnly = dutyScope === "accepted";
  const mixed = dutyScope === "mixed";
  const rosterPending = pendingOnly || dutyScope === "pending";
  const scopedDuties = mixed || confirmedOnly || rosterPending || Boolean(reminder);
  const mixedLabel = { en: "Only selected pending and confirmed duties", de: "Nur ausgewählte angefragte und bestätigte Dienste",
    fr: "Services en attente et confirmés sélectionnés uniquement", it: "Solo turni selezionati in attesa e confermati" }[getActiveLanguage()];
  const confirmedLabel = { en: "Only selected confirmed duties", de: "Nur ausgewählte bestätigte Dienste",
    fr: "Services confirmés sélectionnés uniquement", it: "Solo turni confermati selezionati" }[getActiveLanguage()];
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>(() => initialEventIds ? [...initialEventIds] : [event.id]);
  const [excludedSlots, setExcludedSlots] = useState(new Set<string>());
  const [dateChoices, setDateChoices] = useState(new Map<string, string[]>());
  const [selected, setSelected] = useState<string[]>([]);
  const labels = filterLabels[getActiveLanguage()];
  const [serviceFilter, setServiceFilter] = useState("");
  const [recipientQuery, setRecipientQuery] = useState("");
  const [linkFilter, setLinkFilter] = useState("");
  const [coverageFilter, setCoverageFilter] = useState("");
  const [responseFilter, setResponseFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [roleCategory, setRoleCategory] = useState("");
  const [includeAgendaLinks, setIncludeAgendaLinks] = useState(false);
  const [includeAttachmentLinks, setIncludeAttachmentLinks] = useState(false);
  const [includeDutyLinks, setIncludeDutyLinks] = useState(false);
  const [includeDuties, setIncludeDuties] = useState(Boolean(scopedDuties));
  const [includeSongList, setIncludeSongList] = useState(false);
  const [title, setTitle] = useState(() => event.title.slice(0, 120));
  const [body, setBody] = useState("");
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const composer = useRef<HTMLDetailsElement>(null);
  const openedFromRoster = useRef(false);
  const lastAgendaRequestId = useRef<number | undefined>(undefined);
  const placeholderTarget = useRef<"subject" | "message">("message");
  const [preview, setPreview] = useState<(Preview & { requestKey: string; expiresAt?: number })>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const volunteerLabels = useMemo(() => duplicateVolunteerLabels(contacts), [contacts]);
  const activeEvents = useMemo(() => events.filter((candidate) => !candidate.cancelledAt)
    .sort((left, right) => left.eventDate.localeCompare(right.eventDate) || left.startTime.localeCompare(right.startTime)), [events]);
  const availableEvents = activeEvents.some((candidate) => candidate.id === event.id)
    ? activeEvents : [event, ...activeEvents];
  const eventLabel = useMemo(() => serviceLabels(availableEvents), [availableEvents]);
  const selectedEvents = selectedEventIds.flatMap((id) => {
    const selectedEvent = availableEvents.find((candidate) => candidate.id === id);
    return selectedEvent ? [selectedEvent] : [];
  });
  const activeService = selectedEvents.length > 1 && selectedEvents.some(item => item.id === serviceFilter) ? serviceFilter : "";
  const [limitToRoster, setLimitToRoster] = useState(true);
  const slotKey = (item: ServiceEvent, index: number) => {
    const position = item.positions![index];
    return JSON.stringify([item.id, index, position.contactId, position.name, position.staffingRoleId, position.category?.trim()]);
  };
  const matchPosition = reminder
    ? (role: ServicePosition, item: ServiceEvent, index: number) =>
        reminder.slots.has(slotKey(item, index)) && (role.responseStatus ?? role.sourceResponseStatus ?? "pending") === "pending"
    : mixed ? (role: ServicePosition, item: ServiceEvent, index: number) => Boolean(rosterMatches?.(role, item, index))
    : confirmedOnly ? (role: ServicePosition, item: ServiceEvent, index: number) =>
      (role.responseStatus ?? role.sourceResponseStatus) === "accepted" && Boolean(rosterMatches?.(role, item, index))
    : rosterPending || limitToRoster ? rosterMatches : undefined;
  const assignments = staffAssignments(selectedEvents, matchPosition).filter(slot => !reminder || canRemind(slot.event, slot.index));
  const assigned = new Set(assignments.map(role => role.contactId));
  const recipients = contacts.filter(person => assigned.has(person.id) && !person.archivedAt);
  const recipientIds = new Set(recipients.map(person => person.id));
  const categories = new Map<string, string>();
  for (const role of assignments) {
    if (!recipientIds.has(role.contactId)) continue;
    const key = categoryKey(role.category);
    categories.set(key, role.category || translate("events.staffMailNoRoleCategory"));
  }
  const effectiveCategory = categories.has(roleCategory) ? roleCategory : "";
  const roleNames = new Map<string, string>();
  for (const role of assignments) {
    if (!recipientIds.has(role.contactId) || !role.name.trim()
      || (effectiveCategory && categoryKey(role.category) !== effectiveCategory)) continue;
    roleNames.set(categoryKey(role.name.trim()), role.name.trim());
  }
  const effectiveRole = roleNames.has(roleFilter) ? roleFilter : "";
  const terms = eventSearchTerms(recipientQuery);
  const eligiblePeople = new Map(recipients.map(person => [person.id, person]));
  const [review, remove, outside] = reviewLabels[getActiveLanguage()];
  const duties = new Map<string, Map<string, string[]>>();
  const matchingSlots = new Set<string>();
  const matchingDates = new Map<string, Set<string>>();
  const matches = new Map<string, Set<string>>();
  const reminderSlots = new Set<string>();
  const reminderIds = new Set<string>();
  for (const role of assignments) {
    const person = eligiblePeople.get(role.contactId);
    if (!person) continue;
    const statusLabel = labels[role.response === "accepted" ? 3 : 4];
    const description = [eventLabel(role.event), role.category, role.name, statusLabel].filter(Boolean).join(" · ");
    const byEvent = duties.get(person.id) ?? new Map<string, string[]>();
    const list = byEvent.get(role.event.id) ?? [];
    list.push([role.category, role.name, statusLabel].filter(Boolean).join(" · "));
    byEvent.set(role.event.id, list);
    duties.set(person.id, byEvent);
    if ((activeService && role.event.id !== activeService)
      || (effectiveCategory && categoryKey(role.category) !== effectiveCategory)
      || (effectiveRole && categoryKey(role.name.trim()) !== effectiveRole)
      || (responseFilter && role.response !== responseFilter)) continue;
    const text = eventSearchTerms([volunteerLabels.get(person.id) ?? [person.firstName, person.lastName].join(" "), role.name, role.category,
      eventLabel(role.event), role.event.eventDate.split("-").reverse().join(".")].join(" ")).join(" ");
    if (!terms.every(term => text.includes(term))) continue;
    if (canRemind(role.event, role.index)) {
      reminderSlots.add(slotKey(role.event, role.index));
      reminderIds.add(role.contactId);
    }
    if (scopedDuties) matchingSlots.add(slotKey(role.event, role.index));
    const dates = matchingDates.get(person.id) ?? new Set<string>();
    dates.add(role.event.id);
    matchingDates.set(person.id, dates);
    const roles = matches.get(person.id) ?? new Set<string>();
    roles.add(selectedEvents.length > 1 ? description : role.name + " · " + statusLabel);
    matches.set(person.id, roles);
  }
  const shown = recipients.filter(person => matches.has(person.id));
  const shownIds = new Set(shown.map(person => person.id));
  const canCompose = canEmailAssignedStaff(availableEvents, contacts);
  const personIds = recipients.filter((person) => selected.includes(person.id)).map((person) => person.id);
  const [removedRecipients, setRemovedRecipients] = useState<Set<string>>(() => new Set());
  const lostRecipients = selected.filter(id => !recipientIds.has(id));
  const [removedEvents, setRemovedEvents] = useState<Set<string>>(() => new Set());
  const lostEvents = selectedEventIds.filter(id => !selectedEvents.some(item => item.id === id));
  const [removedDates, setRemovedDates] = useState(false);
  const [changedDuties, setChangedDuties] = useState(false);
  const [addedDates, setAddedDates] = useState(false);
  const reviewRoster = addedDates || changedDuties || removedDates || removedRecipients.size > 0 || lostRecipients.length > 0 ||
    removedEvents.size > 0 || lostEvents.length > 0;
  useEffect(() => {
    if (!lostEvents.length) return;
    setRemovedEvents(previous => new Set([...previous, ...lostEvents]));
    setSelectedEventIds(current => current.filter(id => !lostEvents.includes(id)));
    setDateChoices(current => new Map([...current].map(([id, dates]) =>
      [id, dates.filter(date => !lostEvents.includes(date))] as const)));
    setPreview(undefined);
  }, [lostEvents]);
  useEffect(() => {
    if (!lostRecipients.length) return;
    setRemovedRecipients(previous => new Set([...previous, ...lostRecipients]));
    setSelected(current => current.filter(id => !lostRecipients.includes(id)));
    setDateChoices(current => {
      const next = new Map(current);
      for (const id of lostRecipients) next.delete(id);
      return next;
    });
    setPreview(undefined);
  }, [lostRecipients]);
  const outsideIds = personIds.filter(id => !shownIds.has(id));
  const hiddenCount = outsideIds.length;
  const allShownSelected = [...shownIds].every(id => selected.includes(id));
  const selectionWouldExceedLimit = new Set([...personIds, ...shownIds]).size > maxStaffRecipients;
  const eventChoices = new Map(personIds.map(id => {
    const chosen = dateChoices.get(id);
    return [id, [...duties.get(id)!.keys()].filter(key => !chosen || chosen.includes(key))] as const;
  }));
  // Compare only dates still in the draft. Unchecking an event is intentional.
  const dateKey = (contactId: string, eventId: string) => JSON.stringify([contactId, eventId]);
  function focusRecipientDate(key: string, preferUnchecked = false) {
    const target = reviewNodes.current.get(key);
    const details = target?.closest("details");
    if (!target || !details) return;
    details.open = true;
    const field = preferUnchecked ? target.querySelector<HTMLInputElement>("input:enabled:not(:checked)") : null;
    (field ?? target).focus();
    target.scrollIntoView({ block: "nearest" });
  }
  const [reviewDatesByPerson, setReviewDatesByPerson] = useState(new Set<string>());
  const reviewNodes = useRef(new Map<string, HTMLLIElement>());
  const previousDates = useRef(new Map<string, string[]>());
  const previousAvailable = useRef(new Map<string, Set<string>>());
  const previousScope = useRef({ events: new Set<string>(), reminder: Boolean(reminder), limitToRoster });
  useLayoutEffect(() => {
    const scope = previousScope.current;
    previousScope.current = { events: new Set(selectedEventIds), reminder: Boolean(reminder), limitToRoster };
    const preserved = new Map<string, string[]>();
    if (!reminder && !scope.reminder && scope.limitToRoster === limitToRoster) {
      for (const [id, dates] of eventChoices) {
        const prior = previousAvailable.current.get(id);
        if (!prior || dateChoices.has(id)) continue;
        const kept = dates.filter(date => !scope.events.has(date) || prior.has(date));
        if (kept.length !== dates.length) preserved.set(id, kept);
      }
    }
    const changed = personIds.filter(id => {
      const prior = dateChoices.get(id) ?? previousDates.current.get(id);
      return prior?.some(date => selectedEventIds.includes(date) && !lostEvents.includes(date)
        && !duties.get(id)?.has(date));
    });
    previousAvailable.current = new Map(personIds.map(id => [id, new Set(duties.get(id)!.keys())]));
    previousDates.current = eventChoices;
    if (!changed.length && !preserved.size) return;
    setDateChoices(current => {
      const next = new Map(current);
      for (const id of changed) next.set(id, eventChoices.get(id)!);
      for (const [id, dates] of preserved) next.set(id, dates);
      return next;
    });
    if (changed.length) setRemovedDates(true);
    if (preserved.size) {
      const added = [...preserved].flatMap(([id, kept]) => eventChoices.get(id)!
        .filter(date => !kept.includes(date)).map(date => dateKey(id, date)));
      setReviewDatesByPerson(current => new Set([...current, ...added]));
      setAddedDates(true);
    }
    setPreview(undefined);
  });
  const narrowerDates = shown.some(person => matchingDates.get(person.id)!.size < duties.get(person.id)!.size);
  const [onlyDates, datesHelp, restoreDates] = {
    en: ["Select matching dates only", "For visible recipients, include only events matching the current filters. Other selections stay unchanged.", "All dates for selected people shown"],
    de: ["Nur passende Termine auswählen", "Für sichtbare Empfänger werden nur passende Anlässe ausgewählt. Andere Auswahlen bleiben erhalten.", "Alle Termine der sichtbaren ausgewählten Personen"],
    fr: ["Sélectionner les dates correspondantes", "Seules les dates correspondant aux filtres seront sélectionnées pour les destinataires visibles. Les autres choix restent inchangés.", "Toutes les dates des personnes sélectionnées visibles"],
    it: ["Seleziona solo le date corrispondenti", "Per i destinatari visibili includi solo gli eventi che corrispondono ai filtri. Le altre selezioni restano invariate.", "Tutte le date delle persone selezionate visibili"],
  }[getActiveLanguage()];
  function selectMatchingDates() {
    if (busy || selectionWouldExceedLimit) return;
    changeRecipients(shownIds, true);
    setDateChoices(current => {
      const next = new Map(current);
      for (const [id, dates] of matchingDates) next.set(id, [...dates]);
      return next;
    });
  }
  const needsDate = personIds.some(id => !eventChoices.get(id)?.length);
  const pendingByDate = new Map<string, typeof assignments>();
  if (scopedDuties) for (const slot of assignments) {
    const key = dateKey(slot.contactId, slot.event.id);
    const entries = pendingByDate.get(key) ?? [];
    entries.push(slot);
    pendingByDate.set(key, entries);
  }
  // Compare assignments only on dates retained in the same draft. Opening a
  // reminder or selecting another date explicitly starts a new selection.
  const previousDuties = useRef(new Map<string, Map<string, string>>());
  useLayoutEffect(() => {
    const current = new Map<string, Map<string, string>>();
    const added: string[] = [];
    const changed = new Set<string>();
    if (scopedDuties && !reminder) for (const [id, dates] of eventChoices) {
      for (const date of dates) {
        const key = dateKey(id, date);
        const prior = previousDuties.current.get(key);
        const slots = new Map<string, string>();
        for (const slot of pendingByDate.get(key) ?? []) {
          const identity = slotKey(slot.event, slot.index);
          slots.set(identity, slot.response);
          if (prior && !prior.has(identity)) added.push(identity);
          if (prior && prior.get(identity) !== slot.response) changed.add(key);
        }
        if (prior && prior.size !== slots.size) changed.add(key);
        current.set(key, slots);
      }
    }
    previousDuties.current = current;
    if (!changed.size) return;
    setReviewDatesByPerson(previous => new Set([...previous, ...changed]));
    if (added.length) setExcludedSlots(previous => new Set([...previous, ...added]));
    setChangedDuties(true);
    setPreview(undefined);
  });
  const included = (slot: typeof assignments[number]) => !excludedSlots.has(slotKey(slot.event, slot.index));
  const canNarrowDuties = scopedDuties && assignments.some(slot =>
    matchingDates.get(slot.contactId)?.has(slot.event.id) &&
    matchingSlots.has(slotKey(slot.event, slot.index)) !== included(slot));
  const hasNewMatches = scopedDuties && personIds.length > 0 && assignments.some(slot =>
    matchingSlots.has(slotKey(slot.event, slot.index)) &&
    (!eventChoices.get(slot.contactId)?.includes(slot.event.id) || !included(slot)));
  function addMatchingDuties() {
    if (busy || selectionWouldExceedLimit || !hasNewMatches || reviewRoster) return;
    changeRecipients(shownIds, true);
    const dates = new Map(dateChoices);
    for (const [id, matches] of matchingDates) {
      dates.set(id, [...new Set([...(eventChoices.get(id) ?? []), ...matches])]);
    }
    const excluded = new Set(excludedSlots);
    for (const slot of assignments) {
      if (!matchingDates.get(slot.contactId)?.has(slot.event.id)) continue;
      const key = slotKey(slot.event, slot.index);
      if (matchingSlots.has(key)) excluded.delete(key);
      // Newly selected dates must not bring unrelated roles into the email.
      else if (!eventChoices.get(slot.contactId)?.includes(slot.event.id)) excluded.add(key);
    }
    setDateChoices(dates);
    setExcludedSlots(excluded);
  }
  const selectedMatches = scopedDuties ? assignments.filter(slot =>
    eventChoices.get(slot.contactId)?.includes(slot.event.id) && included(slot) &&
    matchingSlots.has(slotKey(slot.event, slot.index))) : [];
  function removeMatchingDuties() {
    if (busy || reviewRoster || !selectedMatches.length) return;
    const excluded = new Set(excludedSlots);
    const dates = new Map(dateChoices);
    const people = new Set(personIds);
    const affected = new Set<string>();
    for (const slot of selectedMatches) {
      affected.add(dateKey(slot.contactId, slot.event.id));
      excluded.add(slotKey(slot.event, slot.index));
    }
    for (const [id, chosen] of eventChoices) {
      const keep = chosen.filter(date => {
        const key = dateKey(id, date);
        if (!affected.has(key)) return true;
        const slots = pendingByDate.get(key) ?? [];
        if (slots.some(slot => !excluded.has(slotKey(slot.event, slot.index)))) return true;
        // Drop the empty date without leaving every slot unchecked if it is selected again.
        for (const slot of slots) excluded.delete(slotKey(slot.event, slot.index));
        return false;
      });
      if (keep.length === chosen.length) continue;
      if (keep.length) dates.set(id, keep);
      else {
        dates.delete(id);
        people.delete(id);
      }
    }
    setSelected([...people]);
    setDateChoices(dates);
    setExcludedSlots(excluded);
    setPreview(undefined);
    setError("");
    setStatus("");
  }
  function selectMatchingDuties() {
    if (busy || selectionWouldExceedLimit || !canNarrowDuties) return;
    selectMatchingDates();
    setExcludedSlots(current => {
      const next = new Set(current);
      for (const slot of assignments) {
        if (!matchingDates.get(slot.contactId)?.has(slot.event.id)) continue;
        const key = slotKey(slot.event, slot.index);
        if (matchingSlots.has(key)) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }
  const needsDuty = scopedDuties && personIds.some(id => eventChoices.get(id)?.some(eventId =>
    !pendingByDate.get(dateKey(id, eventId))?.some(included)));
  const pendingDuties = scopedDuties ? assignments.filter(included).flatMap(({ event, index, contactId, name, response, category }) =>
    eventChoices.get(contactId)?.includes(event.id) ? [{ eventId: event.id, index, contactId, name,
      expectedCategory: category, expectedRoleId: event.positions?.[index]?.staffingRoleId ?? "",
      ...(confirmedOnly || (mixed && response === "accepted") ? { expectedResponse: "accepted" } : {}) }] : []) : undefined;
  const recipientEvents = matchPosition || personIds.some(id => dateChoices.has(id))
    ? personIds.map(contactId => ({ contactId, eventIds: eventChoices.get(contactId)! })) : undefined;
  const datePrompt = ({
    en: "Choose at least one event per recipient in the recipient review.",
    de: "Wähle in der Empfängerliste pro Person mindestens eine Veranstaltung aus.",
    fr: "Choisissez au moins un événement par personne dans la liste des destinataires.",
    it: "Seleziona almeno un evento per persona nella lista dei destinatari.",
  })[getActiveLanguage()];
  const requestKey = JSON.stringify({
    departmentId,
    // Local preview identity only. The mail request continues to use contact IDs.
    recipientData: personIds.map(id => {
      const person = eligiblePeople.get(id);
      return [person?.firstName, person?.lastName, person?.email];
    }),
    recipientEvents,
    pendingDuties,
    personIds,
    eventIds: selectedEventIds,
    eventData: selectedEvents.map((selectedEvent) => [selectedEvent.id, selectedEvent.title, selectedEvent.eventDate, selectedEvent.startTime,
      selectedEvent.endTime, selectedEvent.isAllDay, selectedEvent.location, selectedEvent.room,
      (selectedEvent.positions ?? []).map((role) => [role.contactId, role.responseStatus ?? role.sourceResponseStatus, role.name, role.category]),
      includeSongList ? selectedEvent.timePlan?.map(item => [
        item.songId, item.arrangementId, Boolean(item.songRestricted), Boolean(item.arrangementUnavailable),
      ]) : undefined]),
    includeAttachmentLinks,
    includeAgendaLinks,
    includeSongList,
    includeDuties,
    includeDutyLinks,
    title: title.trim(),
    body: body.trim(),
  });
  const confirmedPreview = preview?.requestKey === requestKey ? preview : undefined;
  useEffect(() => {
    // Don't revive a previous approval if a later refresh reverts the change.
    if (preview && preview.requestKey !== requestKey) setPreview(undefined);
  }, [preview, requestKey]);
  const deliveries = confirmedPreview?.staffDeliveries;
  const [agendaYes, agendaNo, filesYes, filesNo] = {
    en: ["Run sheet included", "No run sheet link", "Attachment link included", "No attachment link"],
    de: ["Ablaufplan verlinkt", "Kein Link zum Ablaufplan", "Anhänge verlinkt", "Kein Link zu Anhängen"],
    fr: ["Lien vers le programme inclus", "Sans lien vers le programme", "Lien vers les pièces jointes inclus", "Sans lien vers les pièces jointes"],
    it: ["Link alla scaletta incluso", "Nessun link alla scaletta", "Link agli allegati incluso", "Nessun link agli allegati"],
  }[getActiveLanguage()];
  const dutyStatus = {
    en: ["Response link included", "No response link"], de: ["Antwortlink enthalten", "Kein Antwortlink"],
    fr: ["Lien de réponse inclus", "Sans lien de réponse"], it: ["Link di risposta incluso", "Nessun link di risposta"],
  }[getActiveLanguage()];
  function linkSummary(row: NonNullable<Preview["staffDeliveries"]>[number] | undefined, eventId: string) {
    const links = row?.eventLinks?.find(entry => entry.eventId === eventId);
    if (!links) return null;
    const songs = { en: "Songs", de: "Lieder", fr: "Chants", it: "Canti" }[getActiveLanguage()];
    const text = [includeDutyLinks && dutyStatus[links.duties ? 0 : 1], includeAgendaLinks && (links.agenda ? agendaYes : agendaNo),
      includeAttachmentLinks && (links.attachments ? filesYes : filesNo),
      includeSongList && links.songCount !== undefined && songs + " (" + links.songCount + ")"].filter(Boolean).join(" · ");
    return text ? <small> · {text}</small> : null;
  }
  const [reviewLinks, allEmails, noSongs, showSample, reviewOnly] = {
    en: ["Check email contents", "All planned emails", "No songs listed", "View sample", "This view does not change the recipients."],
    de: ["E-Mail-Inhalt prüfen", "Alle geplanten E-Mails", "Keine Lieder aufgeführt", "Vorschau anzeigen", "Die Empfängerliste bleibt unverändert."],
    fr: ["Vérifier le contenu", "Tous les courriels prévus", "Aucun chant indiqué", "Voir l’aperçu", "Cette vue ne modifie pas les destinataires."],
    it: ["Controlla contenuto", "Tutte le email previste", "Nessun brano elencato", "Vedi anteprima", "Questa vista non modifica i destinatari."],
  }[getActiveLanguage()];
  type EventLink = NonNullable<NonNullable<Preview["staffDeliveries"]>[number]["eventLinks"]>[number];
  function missingContent(key: string, link: EventLink) {
    if (key === "duties") return !link.duties;
    if (key === "agenda") return link.agenda === false;
    if (key === "attachments") return link.attachments === false;
    return link.songCount === 0;
  }
  const linkChecks = [
    { key: "duties", label: dutyStatus[1], enabled: includeDutyLinks },
    { key: "agenda", label: agendaNo, enabled: includeAgendaLinks },
    { key: "attachments", label: filesNo, enabled: includeAttachmentLinks },
    { key: "songs", label: noSongs, enabled: includeSongList },
  ].filter(check => check.enabled).map(check => ({
    ...check,
    rows: deliveries?.filter(row => row.eventLinks?.some(link =>
      missingContent(check.key, link))) ?? [],
  })).filter(check => check.rows.length);
  const selectedCheck = linkChecks.find(check => check.key === linkFilter);
  const reviewedEmails = selectedCheck?.rows ?? deliveries ?? [];
  useEffect(() => { if (!confirmedPreview) setLinkFilter(""); }, [confirmedPreview]);
  const missing = deliveries ? personIds.filter(id => !deliveries.some(row => row.contactId === id)) : [];
  const [byEvent, chosenLabel, eligibleLabel, noSelection, noDelivery, pendingCheck] = {
    en: ["Recipients by event", "Selected", "Can receive email", "No recipients selected", "No eligible recipients", "Preview to check eligibility"],
    de: ["Empfänger pro Anlass", "Ausgewählt", "E-Mail möglich", "Keine Empfänger ausgewählt", "Keine erreichbaren Empfänger", "Erreichbarkeit in der Vorschau prüfen"],
    fr: ["Destinataires par événement", "Sélectionnés", "Envoi possible", "Aucun destinataire sélectionné", "Aucun destinataire joignable", "Vérifier dans l’aperçu"],
    it: ["Destinatari per evento", "Selezionati", "Invio possibile", "Nessun destinatario selezionato", "Nessun destinatario raggiungibile", "Verifica nell’anteprima"],
  }[getActiveLanguage()];
  const byContact = deliveries && new Map(deliveries.map(row => [row.contactId, row.eventIds]));
  const coverage = selectedEvents.map(item => {
    const ids = personIds.filter(id => eventChoices.get(id)?.includes(item.id));
    const eligible = !confirmedPreview ? undefined : !confirmedPreview.emailConfigured ? []
      : byContact && ids.every(id => !byContact.has(id) || Array.isArray(byContact.get(id)))
        ? ids.filter(id => byContact.get(id)?.includes(item.id)) : undefined;
    const matched = [...shownIds].filter(id => matchingDates.get(id)?.has(item.id));
    const additions = matched.filter(id => !ids.includes(id));
    const removals = matched.filter(id => ids.includes(id));
    const state = !ids.length ? "empty" : !eligible ? "unchecked" : !eligible.length ? "none"
      : eligible.length < ids.length ? "partial" : "all";
    return { item, ids, eligible, additions, removals, state };
  });
  const [allDates, unchecked, partial, complete, filterHelp] = {
    en: ["All dates", "Eligibility unchecked", "Some recipients eligible", "All selected recipients eligible", "Filtering dates here only changes the review. It does not change who receives email."],
    de: ["Alle Termine", "Erreichbarkeit ungeprüft", "Einige Empfänger erreichbar", "Alle ausgewählten Empfänger erreichbar", "Der Datumsfilter ändert nur die Ansicht. Die Empfängerliste bleibt gleich."],
    fr: ["Toutes les dates", "Envoi non vérifié", "Certains destinataires joignables", "Tous les destinataires sélectionnés joignables", "Le filtre de dates modifie uniquement l’affichage. Les destinataires restent les mêmes."],
    it: ["Tutte le date", "Invio non verificato", "Alcuni destinatari raggiungibili", "Tutti i destinatari selezionati raggiungibili", "Il filtro delle date modifica solo la vista. I destinatari rimangono gli stessi."],
  }[getActiveLanguage()];
  const coverageOptions = Object.entries({empty: noSelection, unchecked, none: noDelivery, partial, all: complete})
    .map(([value, label]) => ({ value, label, count: coverage.filter(row => row.state === value).length }))
    .filter(option => option.count);
  const currentCoverage = coverageOptions.find(option => option.value === coverageFilter);
  const hasCoverage = Boolean(currentCoverage);
  useEffect(() => {
    if (coverageFilter && !hasCoverage) setCoverageFilter("");
  }, [coverageFilter, hasCoverage]);
  const omitDate = {
    en: "Exclude this date from email", de: "Diesen Termin aus der E-Mail entfernen",
    fr: "Retirer cette date du courriel", it: "Escludi questa data dall’email",
  }[getActiveLanguage()];
  const [notSelected, addOne, removeOne] = {
    en: ["Matching staff not selected", "Add for this event", "Remove for this event"],
    de: ["Passende, nicht ausgewählte Mitarbeitende", "Für diesen Anlass hinzufügen", "Für diesen Anlass entfernen"],
    fr: ["Personnes correspondantes non sélectionnées", "Ajouter pour cet événement", "Retirer pour cet événement"],
    it: ["Collaboratori corrispondenti non selezionati", "Aggiungi per questo evento", "Rimuovi per questo evento"],
  }[getActiveLanguage()];
  const [addForDate, removeForDate, dateHelp] = {
    en: ["Add matching staff", "Remove matching staff", "Changes apply only to this event and staff matching the current filters."],
    de: ["Passende Mitarbeitende hinzufügen", "Passende Mitarbeitende entfernen", "Änderungen gelten nur für diesen Anlass und Mitarbeitende, die den aktuellen Filtern entsprechen."],
    fr: ["Ajouter les personnes filtrées", "Retirer les personnes filtrées", "Seules les personnes correspondant aux filtres pour cet événement sont concernées."],
    it: ["Aggiungi collaboratori filtrati", "Rimuovi collaboratori filtrati", "Le modifiche riguardano solo questo evento e i collaboratori che corrispondono ai filtri."]
  }[getActiveLanguage()];
  function changeEventRecipients(eventId: string, ids: string[], add: boolean) {
    if (busy || !ids.length) return;
    const nextSelected = new Set(personIds);
    const nextDates = new Map(dateChoices);
    for (const id of ids) {
      const dates = new Set(eventChoices.get(id));
      if (add) dates.add(eventId);
      else dates.delete(eventId);
      if (dates.size) {
        nextSelected.add(id);
        nextDates.set(id, [...dates]);
      } else {
        nextSelected.delete(id);
        nextDates.delete(id);
      }
    }
    if (nextSelected.size > maxStaffRecipients) return;
    setSelected([...nextSelected]);
    setDateChoices(nextDates);
    setPreview(undefined);
    setError("");
    setStatus("");
  }
  const [exportLabel, recipientColumn, rolesColumn, eligibilityColumn, unavailableLabel] = {
    en: ["Export recipient review (CSV)", "Recipient", "Roles", "Eligibility", "Cannot receive this email"],
    de: ["Empfängerprüfung exportieren (CSV)", "Empfänger", "Dienste", "Erreichbarkeit", "E-Mail nicht zustellbar"],
    fr: ["Exporter la vérification des destinataires (CSV)", "Destinataire", "Rôles", "Éligibilité", "Envoi impossible"],
    it: ["Esporta verifica destinatari (CSV)", "Destinatario", "Ruoli", "Idoneità", "Invio non disponibile"],
  }[getActiveLanguage()];
  function recipientRoles(id: string, eventId: string) {
    return scopedDuties
      ? pendingByDate.get(dateKey(id, eventId))?.filter(included).map(slot =>
        [slot.category, slot.name, "#" + (slot.index + 1), labels[slot.response === "accepted" ? 3 : 4]].filter(Boolean).join(" · ")).join(", ") || "—"
      : duties.get(id)?.get(eventId)?.join(", ") ?? "";
  }
  const reviewDates = coverage.filter(row => !currentCoverage || row.state === currentCoverage.value);
  const unreachableCount = reviewDates.reduce((n, row) => n + (row.eligible ? row.ids.length - row.eligible.length : 0), 0);
  const [exportDuties, categoryColumn, positionColumn, roleColumn] = {
    en: ["Export selected duties (CSV)", "Category", "Position number", "Role"],
    de: ["Ausgewählte Dienste exportieren (CSV)", "Kategorie", "Positionsnummer", "Dienst"],
    fr: ["Exporter les services sélectionnés (CSV)", "Catégorie", "Numéro de poste", "Rôle"],
    it: ["Esporta incarichi selezionati (CSV)", "Categoria", "Numero posizione", "Ruolo"]
  }[getActiveLanguage()];
  const dutyCount = scopedDuties ? reviewDates.reduce((total, { item, ids }) => total + ids.reduce((count, id) =>
    count + (pendingByDate.get(dateKey(id, item.id))?.filter(included).length ?? 0), 0), 0) : 0;
  const dutyRows = () => scopedDuties ? reviewDates.flatMap(({ item, ids, eligible }) => ids.flatMap(id =>
    (pendingByDate.get(dateKey(id, item.id)) ?? []).filter(included).map(slot => [
      eventLabel(item), recipientName(id), slot.category, String(slot.index + 1), slot.name,
      labels[slot.response === "accepted" ? 3 : 4], !eligible ? pendingCheck : eligible.includes(id) ? eligibleLabel : unavailableLabel
    ]))) : [];
  function exportReview(unreachableOnly = false) {
    const rows = [[byEvent, recipientColumn, rolesColumn, eligibilityColumn]];
    for (const { item, ids: selected, eligible } of reviewDates) {
      const ids = unreachableOnly ? selected.filter(id => eligible && !eligible.includes(id)) : selected;
      if (unreachableOnly && !ids.length) continue;
      if (!ids.length) rows.push([eventLabel(item), "", "", noSelection]);
      for (const id of ids) rows.push([eventLabel(item), recipientName(id), recipientRoles(id, item.id),
        !eligible ? pendingCheck : eligible.includes(id) ? eligibleLabel : unavailableLabel]);
    }
    downloadReview(rows, unreachableOnly ? "staff-email-follow-up.csv" : "staff-email-review.csv");
  }
  function downloadReview(rows: string[][], filename: string) {
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.download = filename;
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const recipientName = (id: string) => {
    const person = eligiblePeople.get(id);
    return person ? volunteerLabels.get(id) ?? [person.firstName, person.lastName].filter(Boolean).join(" ") : "";
  };

  useEffect(() => {
    const details = composer.current;
    if (agendaRequestId === undefined || agendaRequestId === lastAgendaRequestId.current || busy || !details) return;
    lastAgendaRequestId.current = agendaRequestId;
    setIncludeAgendaLinks(true);
    setBody(current => current.trim() ? current : translate("events.staffMailAgendaMessage"));
    setPreview(undefined);
    setError("");
    setStatus("");
    details.open = true;
    details.querySelector("summary")?.focus();
  }, [agendaRequestId, busy, canCompose]);

  useEffect(() => {
    const details = composer.current;
    if (!initialEventIds || openedFromRoster.current || !details) return;
    openedFromRoster.current = true;
    details.open = true;
    details.querySelector("summary")?.focus();
    details.scrollIntoView({ block: "start" });
  }, [initialEventIds, canCompose]);

  function changeEvents(next: string[]) {
    const bounded = [...new Set([event.id, ...next])].slice(0, 10);
    setSelectedEventIds(bounded);
    setServiceFilter(current => bounded.includes(current) ? current : "");
    setDateChoices(current => new Map([...current].map(([id, dates]) =>
      [id, dates.filter(date => bounded.includes(date))] as const)));
    const nextEvents = bounded.flatMap((id) => {
      const candidate = availableEvents.find((item) => item.id === id);
      return candidate ? [candidate] : [];
    });
    const nextAssigned = new Set(staffAssignments(nextEvents, matchPosition).map(role => role.contactId));
    const eligible = new Set(contacts.filter((person) => nextAssigned.has(person.id) && !person.archivedAt).map((person) => person.id));
    setSelected((current) => current.filter((id) => eligible.has(id)));
    setPreview(undefined);
  }

  function changeRecipients(ids: Iterable<string>, select: boolean) {
    const changed = [...ids];
    if (!select) setDateChoices(current => {
      const next = new Map(current);
      for (const id of changed) next.delete(id);
      return next;
    });
    setSelected(current => {
      const next = new Set(current.filter(id => recipientIds.has(id)));
      for (const id of changed) {
        if (select) next.add(id);
        else next.delete(id);
      }
      return next.size <= maxStaffRecipients ? [...next] : current;
    });
    setPreview(undefined);
  }

  function insertInComposer(target: "subject" | "message", kind: "firstName" | "lastName" | "bold" | "italic" | "bullet" | "link") {
    const field = target === "subject" ? titleField.current : bodyField.current;
    if (!field) return;
    const value = field.value;
    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? start;
    const selection = value.slice(start, end);
    let before = value.slice(0, start);
    const after = value.slice(end);
    let inserted = selection;
    let selectionStart = start;
    let selectionEnd = end;

    if (kind === "firstName" || kind === "lastName") {
      inserted = "{{person." + kind + "}}";
      selectionStart = selectionEnd = start + inserted.length;
    } else if (kind === "bullet") {
      const lineStart = before.lastIndexOf("\n") + 1;
      const lines = (value.slice(lineStart, start) + selection).split("\n");
      before = value.slice(0, lineStart);
      inserted = lines.map(line => line.startsWith("- ") ? line : "- " + line).join("\n");
      selectionStart = selectionEnd = before.length + inserted.length;
    } else if (kind === "link") {
      const label = selection || translate("events.staffMailLink");
      inserted = "[" + label + "](https://)";
      selectionStart = start + label.length + 11;
      selectionEnd = selectionStart;
    } else {
      const marker = kind === "bold" ? "**" : "*";
      inserted = marker + selection + marker;
      selectionStart = start + marker.length;
      selectionEnd = selectionStart + selection.length;
    }

    const updated = before + inserted + after;
    if (updated.length > field.maxLength) return;
    if (target === "subject") setTitle(updated);
    else setBody(updated);
    setPreview(undefined);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(selectionStart, selectionEnd);
    });
  }

  function expirePreview() {
    setPreview(undefined);
    setStatus({
      en: "Email preview expired. Preview again before queueing.",
      de: "Die E-Mail-Vorschau ist abgelaufen. Bitte vor dem Versand erneut prüfen.",
      fr: "L’aperçu a expiré. Vérifiez à nouveau le message avant l’envoi.",
      it: "Anteprima scaduta. Controlla di nuovo il messaggio prima dell’invio.",
    }[getActiveLanguage()]);
  }
  useEffect(() => {
    if (busy || confirmedPreview?.expiresAt === undefined) return;
    const timer = window.setTimeout(expirePreview, Math.max(0, confirmedPreview.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [busy, confirmedPreview]);

  async function submit(send: boolean, sampleContactId?: string) {
    const startedAt = Date.now();
    if (send && !busy && confirmedPreview?.expiresAt !== undefined && startedAt >= confirmedPreview.expiresAt) {
      expirePreview();
      return;
    }
    if (busy || reviewRoster || needsDate || needsDuty || !personIds.length || !title.trim() || !body.trim() ||
      (send && (!confirmedPreview?.emailConfigured || !confirmedPreview.emailEligibleCount || !confirmedPreview.previewToken))) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/modules/notifications/announcements" + (send ? "" : "/preview"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken, "x-department-id": departmentId },
        body: JSON.stringify({
          title: title.trim(), body: body.trim(), audience: "people", groupIds: [], personIds,
          eventStaff: {
            eventIds: selectedEventIds,
            recipientEvents,
            pendingDuties,
            ...(!send && sampleContactId ? { sampleContactId } : {}),
            includeAgendaLinks,
            includeAttachmentLinks,
            format: "rich",
            ...(includeDutyLinks ? { includeDutyLinks: true } : {}),
            ...(includeDuties ? { includeDuties: true } : {}),
            ...(includeSongList ? { includeSongList: true } : {}),
            ...(send && confirmedPreview ? { previewToken: confirmedPreview.previewToken } : {}),
          },
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not prepare staff email.");
      if (sampleContactId && result.sampleContactId !== sampleContactId) {
        setPreview(undefined);
        throw new Error("This recipient is unavailable. Preview the staff list again.");
      }
      if (send) {
        setPreview(undefined);
        setDateChoices(new Map()); setSelected([]);
        setBody("");
        setStatus("Emails queued: " + result.emailQueuedCount + ".");
      } else {
        setPreview({ ...(result as Preview), requestKey,
          expiresAt: Number.isFinite(result.previewLifetimeMs) ? startedAt + result.previewLifetimeMs : undefined,
        });
      }
    } catch (failure) {
      setPreview(undefined);
      setError(failure instanceof Error ? failure.message : "Could not prepare staff email.");
    } finally { setBusy(false); }
  }

  function prepareReminder(slots: Set<string>, ids: Set<string>) {
    setExcludedSlots(new Set());
    previousDates.current = new Map();
    setReminder(previous => previous ? { ...previous, slots } : { slots, selected, dates: dateChoices, includeDuties,
      filters: [recipientQuery, roleCategory, roleFilter, responseFilter, activeService] });
    setServiceFilter("");
    setRecipientQuery(""); setRoleCategory(""); setRoleFilter(""); setResponseFilter("");
    setSelected([...ids]); setDateChoices(new Map()); setIncludeDuties(true);
    setPreview(undefined); setStatus(""); setError("");
  }
  useImperativeHandle(reminderRef, () => (indices: Set<number>) => {
    const details = composer.current;
    if (!details) return;
    if (!busy && !mixed && !confirmedOnly && !rosterPending && !rosterMatches) {
      const slots = new Set<string>();
      const ids = new Set<string>();
      const activeIds = new Set(contacts.filter(person => !person.archivedAt).map(person => person.id));
      // A previous cue selection must not narrow the next one.
      for (const role of staffAssignments(selectedEvents)) {
        if (role.event.id !== event.id || !canRemind(role.event, role.index) || !canRemind(event, role.index) || !indices.has(role.index) ||
            !activeIds.has(role.contactId) || !event.positions?.[role.index] ||
            slotKey(role.event, role.index) !== slotKey(event, role.index)) continue;
        slots.add(slotKey(role.event, role.index));
        ids.add(role.contactId);
      }
      if (slots.size === indices.size && ids.size && ids.size <= maxStaffRecipients) prepareReminder(slots, ids);
      else {
        setPreview(undefined);
        setSelected([]);
        setError(({ en: "Staffing changed. Review the pending duties again.", de: "Die Einteilung hat sich geändert. Offene Anfragen erneut prüfen.",
          fr: "Les affectations ont changé. Vérifiez les demandes en attente.", it: "Le assegnazioni sono cambiate. Verifica le richieste in sospeso." })[getActiveLanguage()]);
      }
    }
    details.open = true;
    details.querySelector("summary")?.focus();
    details.scrollIntoView({ block: "start" });
  });

  if (!canCompose) return null;
  return <details className="event-details-section event-staff-email" ref={composer}>
    <summary>Email assigned staff</summary>
    {fromEditor && <p role="note">{({
      en: "Email uses saved assignments. Save staffing changes first to update recipients. Sending email does not save this draft.",
      de: "Die Empfängerliste basiert auf gespeicherten Diensten. Speichere Änderungen zuerst, um die Liste zu aktualisieren. Der Versand speichert diesen Entwurf nicht.",
      fr: "Les destinataires correspondent aux affectations enregistrées. Enregistrez les modifications pour actualiser la liste. L’envoi ne sauvegarde pas ce brouillon.",
      it: "I destinatari dipendono dagli incarichi salvati. Salva le modifiche per aggiornare la lista. L’invio non salva questa bozza.",
    })[getActiveLanguage()]}</p>}
    <form onSubmit={(submitEvent) => { submitEvent.preventDefault(); void submit(false); }}>
      <fieldset disabled={busy}>
        <legend>Events and recipients</legend>
        <div className="event-staff-email-events">
          {availableEvents.filter((candidate) => candidate.id === event.id || selectedEventIds.includes(candidate.id)).map((candidate) => <label key={candidate.id}>
            <input type="checkbox" checked={selectedEventIds.includes(candidate.id)} disabled={Boolean(reminder) || candidate.id === event.id}
              onChange={(change) => changeEvents(change.target.checked ? [...selectedEventIds, candidate.id] : selectedEventIds.filter((id) => id !== candidate.id))} />
            {eventLabel(candidate)}{candidate.id === event.id ? " · Opened event" : ""}
          </label>)}
          {!scopedDuties && availableEvents.filter((candidate) => candidate.id !== event.id && !selectedEventIds.includes(candidate.id)).length > 0 && <details>
            <summary>Add another event</summary>
            <div>{availableEvents.filter((candidate) => candidate.id !== event.id && !selectedEventIds.includes(candidate.id)).map((candidate) => <label key={candidate.id}>
              <input type="checkbox" disabled={selectedEventIds.length >= 10} onChange={() => changeEvents([...selectedEventIds, candidate.id])} />{eventLabel(candidate)}
            </label>)}</div>
          </details>}
        </div>
        <small>{selectedEventIds.length} of 10 events selected. Recipients are assigned, non-declined staff on these events.</small>
        {reminder && <button type="button" className="button button-secondary" onClick={() => {
          const [query, category, role, response, service] = reminder.filters;
          setServiceFilter(service ?? "");
          setRecipientQuery(query); setRoleCategory(category); setRoleFilter(role); setResponseFilter(response);
          setSelected(reminder.selected);
          previousDates.current = new Map();
          setDateChoices(reminder.dates);
          setIncludeDuties(reminder.includeDuties);
          setExcludedSlots(new Set());
          setReminder(undefined);
          setPreview(undefined); setStatus(""); setError("");
        }}>{({ en: "Restore previous selection", de: "Vorherige Auswahl wiederherstellen",
          fr: "Rétablir la sélection précédente", it: "Ripristina selezione precedente" })[getActiveLanguage()]}</button>}
        {scopedDuties && <p>{mixed ? mixedLabel : confirmedOnly ? confirmedLabel : ({ en: "Only selected pending duties", de: "Nur ausgewählte offene Anfragen", fr: "Demandes en attente sélectionnées uniquement", it: "Solo richieste in attesa selezionate" })[getActiveLanguage()]}</p>}
        {rosterMatches && !scopedDuties && <label>
          <input type="checkbox" checked={limitToRoster} onChange={change => {
            setLimitToRoster(change.target.checked);
            setDateChoices(new Map()); setSelected([]);
            setPreview(undefined);
            setServiceFilter("");
            setRecipientQuery("");
            setRoleFilter("");
            setRoleCategory("");
            setResponseFilter("");
          }} />
          {({
            en: "Only staff matching the roster filters. Changing this clears recipient selections.",
            de: "Nur Mitarbeitende gemäß Dienstplanfilter. Eine Änderung löscht die Empfängerauswahl.",
            fr: "Limiter aux filtres du planning. Toute modification efface la sélection des destinataires.",
            it: "Solo incarichi filtrati nel piano. La modifica azzera la selezione dei destinatari.",
          })[getActiveLanguage()]}
        </label>}
        {recipients.length > 0 && <div className="form-row">
          {selectedEvents.length > 1 && <label>
            {{ en: "Filter staff by service", de: "Mitarbeitende nach Anlass filtern", fr: "Filtrer par événement", it: "Filtra per evento" }[getActiveLanguage()]}
            <select className="staff-mail-service-filter" value={activeService} onChange={e => setServiceFilter(e.currentTarget.value)}>
              <option value="">{allDates}</option>
              {selectedEvents.map(item => <option key={item.id} value={item.id} data-no-translate>
                {eventLabel(item)}
              </option>)}
            </select>
          </label>}
          <label>{labels[0]}<input type="search" value={recipientQuery}
            onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} onChange={e => setRecipientQuery(e.target.value)} /></label>
          <label>{labels[1]}<select value={responseFilter} onChange={e => setResponseFilter(e.target.value)}>
            <option value="">{labels[2]}</option>
            <option value="accepted">{labels[3]}</option>
            <option value="pending">{labels[4]}</option>
          </select></label>
          <button className="button button-secondary" type="button" disabled={!activeService && !recipientQuery && !responseFilter && !effectiveCategory && !effectiveRole}
            onClick={() => { setServiceFilter(""); setRecipientQuery(""); setRoleCategory(""); setRoleFilter(""); setResponseFilter(""); }}>{labels[6]}</button>
        </div>}
        {!scopedDuties && responseFilter === "pending" && reminderSlots.size > 0 &&
          <button type="button" className="button button-secondary" disabled={reminderIds.size > maxStaffRecipients}
            onClick={() => prepareReminder(reminderSlots, reminderIds)}>
            {({ en: "Prepare reminders for matching duties", de: "Erinnerungen für passende Dienste vorbereiten",
              fr: "Préparer les rappels pour les services correspondants", it: "Prepara promemoria per i servizi corrispondenti" })[getActiveLanguage()]} ({reminderSlots.size})
          </button>}
        {categories.size > 1 && <label>{translate("events.staffMailFilterRoles")}<select value={effectiveCategory}
          onChange={change => { setRoleCategory(change.currentTarget.value); setRoleFilter(""); }}>
          <option value="">{translate("events.staffMailAllRoleCategories")}</option>
          {[...categories].sort((a, b) => a[1].localeCompare(b[1])).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>}
        {(roleNames.size > 1 || effectiveRole) && <label>
          {({ en: "Staff role", de: "Dienst", fr: "Rôle", it: "Ruolo" })[getActiveLanguage()]}
          <select value={effectiveRole} onChange={change => setRoleFilter(change.currentTarget.value)}>
            <option value="">{({ en: "All roles", de: "Alle Dienste", fr: "Tous les rôles", it: "Tutti i ruoli" })[getActiveLanguage()]}</option>
            {[...roleNames].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>}
        {recipients.length > 0 && <div className="event-staff-email-selection">
          <button className="button button-secondary" type="button" disabled={allShownSelected || selectionWouldExceedLimit}
            onClick={() => changeRecipients(shownIds, true)}>{translate("events.staffMailSelectShown")}</button>
          <button className="button button-secondary" type="button" disabled={!personIds.some(id => shownIds.has(id))}
            onClick={() => changeRecipients(shownIds, false)}>{translate("events.staffMailClearShown")}</button>
          {hasNewMatches && <button className="button button-secondary" type="button"
            disabled={busy || reviewRoster || selectionWouldExceedLimit} onClick={addMatchingDuties}>{{
              en: "Add matching duties to selection", de: "Passende Dienste zur Auswahl hinzufügen",
              fr: "Ajouter les services correspondants à la sélection", it: "Aggiungi gli incarichi corrispondenti alla selezione"
            }[getActiveLanguage()]}</button>}
          {selectedMatches.length > 0 && (activeService || recipientQuery.trim() || effectiveCategory || effectiveRole || responseFilter) &&
            <button className="button button-secondary" type="button" disabled={busy || reviewRoster} onClick={removeMatchingDuties}>{{
              en: "Remove matching duties", de: "Passende Dienste entfernen",
              fr: "Retirer les services correspondants", it: "Rimuovi gli incarichi corrispondenti"
            }[getActiveLanguage()]} ({selectedMatches.length})</button>}
          {canNarrowDuties && <>
            <button className="button button-secondary" type="button" disabled={busy || selectionWouldExceedLimit}
              onClick={selectMatchingDuties}>{{
                en: "Select matching duties only", de: "Nur passende Dienste auswählen",
                fr: "Sélectionner uniquement les services correspondants", it: "Seleziona solo gli incarichi corrispondenti"
              }[getActiveLanguage()]}</button>
            <small>{{
              en: "Select visible recipients and only their matching dates and duties. Other recipients stay unchanged.",
              de: "Sichtbare Empfänger mit passenden Terminen und Diensten auswählen. Andere Empfänger bleiben unverändert.",
              fr: "Sélectionner les destinataires visibles avec les dates et services correspondants. Les autres choix restent inchangés.",
              it: "Seleziona i destinatari visibili con date e incarichi corrispondenti. Gli altri destinatari restano invariati."
            }[getActiveLanguage()]}</small>
          </>}
          {narrowerDates && <>
            <button className="button button-secondary" type="button" disabled={busy || selectionWouldExceedLimit}
              onClick={selectMatchingDates}>{onlyDates}</button>
            <small>{datesHelp}</small>
          </>}
          {personIds.some(id => shownIds.has(id) && dateChoices.has(id)) &&
            <button className="button button-quiet" type="button" disabled={busy} onClick={() => {
              setDateChoices(current => {
                const next = new Map(current);
                for (const id of shownIds) next.delete(id);
                return next;
              });
              setPreview(undefined);
            }}>{restoreDates}</button>}
          {hiddenCount > 0 && hiddenCount < personIds.length && <button className="button button-secondary" type="button" disabled={busy}
            onClick={() => changeRecipients(outsideIds, false)}>{{
              en: "Remove recipients outside filters", de: "Empfänger ausserhalb der Filter entfernen",
              fr: "Retirer les destinataires hors filtres", it: "Rimuovi destinatari fuori dai filtri"
            }[getActiveLanguage()]} ({hiddenCount})</button>}
          {hiddenCount > 0 && <button className="button button-quiet" type="button" disabled={busy} onClick={() => changeRecipients(personIds, false)}>
            {translate("events.staffMailClearAll")}</button>}
          <small role="status">{translate("events.staffMailSelectedCount").replace("{count}", String(personIds.length))}
            {hiddenCount > 0 && " · " + translate("events.staffMailHiddenCount").replace("{count}", String(hiddenCount))}</small>
          {(selectionWouldExceedLimit || personIds.length >= maxStaffRecipients) &&
            <small>{translate("events.staffMailRecipientLimit").replace("{limit}", String(maxStaffRecipients))}</small>}
        </div>}
        {selectedEvents.length > 1 && (activeService || recipientQuery.trim()) && <small role="note">{({
          en: "Filtering alone keeps all selected recipients and dates. Review your selection before sending.",
          de: "Beim Filtern bleiben alle gewählten Empfänger und Termine erhalten. Prüfe die Auswahl vor dem Versand.",
          fr: "Les filtres conservent les destinataires et les dates sélectionnés. Vérifiez la sélection avant l’envoi.",
          it: "I filtri mantengono i destinatari e le date selezionati. Controlla la selezione prima dell’invio.",
        })[getActiveLanguage()]}</small>}
        <div className="event-staff-email-recipients">{shown.map((person) => <label key={person.id}>
          <input type="checkbox" checked={selected.includes(person.id)} disabled={personIds.length >= maxStaffRecipients && !selected.includes(person.id)}
            onChange={change => changeRecipients([person.id], change.currentTarget.checked)} /><span data-no-translate>{recipientName(person.id)} · {[...matches.get(person.id)!].join(", ")}</span>
        </label>)}{recipients.length > 0 && !shown.length && <p role="status">{labels[5]}</p>}{!recipients.length && <p>No eligible staff are assigned to the selected events.</p>}</div>
        {recipients.length > 0 && coverage.length > 0 && <details className="event-staff-email-coverage">
          <summary>{byEvent} ({currentCoverage ? currentCoverage.count + " / " : ""}{coverage.length})</summary>
          <label>{byEvent}
            <select value={currentCoverage?.value ?? ""} onChange={event => setCoverageFilter(event.currentTarget.value)}>
              <option value="">{allDates} ({coverage.length})</option>
              {coverageOptions.map(option => <option key={option.value} value={option.value}>{option.label} ({option.count})</option>)}
            </select>
          </label>
          {currentCoverage && <p role="status">{filterHelp}</p>}
          <button type="button" className="button button-secondary staff-email-export" disabled={busy} onClick={() => exportReview()}>{exportLabel}</button>
          {dutyCount > 0 && <button type="button" className="button button-secondary staff-email-duty-export" disabled={busy}
            onClick={() => downloadReview([[byEvent, recipientColumn, categoryColumn, positionColumn, roleColumn, labels[1], eligibilityColumn], ...dutyRows()],
              "staff-email-duties.csv")}>{exportDuties} ({dutyCount})</button>}
          {unreachableCount > 0 && <button type="button" className="button button-secondary staff-email-follow-up" disabled={busy}
            onClick={() => exportReview(true)}>
            {{ en: "Export unreachable recipients (CSV)", de: "Nicht erreichbare Empfänger exportieren (CSV)",
              fr: "Exporter les destinataires injoignables (CSV)", it: "Esporta destinatari non raggiungibili (CSV)" }[getActiveLanguage()]} ({unreachableCount})
          </button>}
          <small>{dateHelp}</small>
          <ul>{coverage.map(({ item, ids, eligible, additions, removals, state }) => <li key={item.id} hidden={!!currentCoverage && currentCoverage.value !== state}>
            <strong data-no-translate>{eventLabel(item)}</strong>
            <div className="event-staff-email-selection">
              <button type="button" className="button button-secondary"
                disabled={busy || !additions.length || new Set([...personIds, ...additions]).size > maxStaffRecipients}
                onClick={() => changeEventRecipients(item.id, additions, true)}>{addForDate} ({additions.length})</button>
              <button type="button" className="button button-quiet" disabled={busy || !removals.length}
                onClick={() => changeEventRecipients(item.id, removals, false)}>{removeForDate} ({removals.length})</button>
            </div>
            {additions.length > 0 && <details className="event-staff-email-unselected">
              <summary>{notSelected} ({additions.length})</summary>
              <ul>{additions.map(id => <li key={id}>
                <span data-no-translate>{recipientName(id)} · {duties.get(id)?.get(item.id)?.join(", ")}</span>{" "}
                <button type="button" className="button button-secondary"
                  disabled={busy || (!eventChoices.has(id) && personIds.length >= maxStaffRecipients)}
                  aria-label={[addOne, recipientName(id), eventLabel(item)].join(" · ")}
                  onClick={() => changeEventRecipients(item.id, [id], true)}>{addOne}</button>
              </li>)}</ul>
            </details>}
            {!ids.length ? <p>{noSelection}</p> : <>
              <p>{chosenLabel} ({ids.length}) · {eligible ? eligible.length
                ? eligibleLabel + " (" + eligible.length + ")" : noDelivery : pendingCheck}</p>
              <ul>{ids.map(id => <li key={id}>
                <span data-no-translate>{recipientName(id)} · {recipientRoles(id, item.id)}</span>
                {removals.includes(id) && <button type="button" className="button button-quiet" disabled={busy}
                  aria-label={[removeOne, recipientName(id), eventLabel(item)].join(" · ")}
                  onClick={() => changeEventRecipients(item.id, [id], false)}>{removeOne}</button>}
                {eligible?.includes(id) && linkSummary(deliveries?.find(row => row.contactId === id), item.id)}
                {eligible && !eligible.includes(id) && <strong> · {unavailableLabel}</strong>}
              </li>)}</ul>
            </>}
          </li>)}</ul>
        </details>}
        {personIds.length > 0 && <details className="event-staff-email-review">
          <summary>{review} ({personIds.length})</summary>
          <ul>{personIds.map(id => {
            const name = recipientName(id);
            return <li key={id}>
              <strong data-no-translate>{name}</strong>
              {!shownIds.has(id) && <small> · {outside}</small>}
              <button type="button" className="button button-quiet" aria-label={remove + " · " + name}
                disabled={busy} onClick={() => changeRecipients([id], false)}>{remove}</button>
              <ul>{[...duties.get(id)!].map(([eventId, roles]) => {
                const dates = eventChoices.get(id)!;
                const label = eventLabel(selectedEvents.find(candidate => candidate.id === eventId)!);
                const slots = pendingByDate.get(dateKey(id, eventId));
                const showSlots = slots && (slots.length > 1 || !slots.every(included));
                return <li key={eventId} tabIndex={-1} ref={node => {
                  const key = dateKey(id, eventId);
                  if (node) reviewNodes.current.set(key, node);
                  else reviewNodes.current.delete(key);
                }}><label>
                  {(duties.get(id)!.size > 1 || dateChoices.has(id)) && <input type="checkbox"
                    aria-label={name + " · " + label} checked={dates.includes(eventId)}
                    onChange={change => {
                      const next = change.target.checked ? [...dates, eventId] : dates.filter(key => key !== eventId);
                      setDateChoices(current => new Map(current).set(id, next));
                      setPreview(undefined);
                    }} />}
                  <span data-no-translate>{label}{!showSlots && " · " + roles.join(", ")}</span>
                </label>
                {showSlots && slots.map(slot => {
                  const key = slotKey(slot.event, slot.index);
                  const duty = [slot.category, slot.name, "#" + (slot.index + 1), mixed && labels[slot.response === "accepted" ? 3 : 4]].filter(Boolean).join(" · ");
                  return <label key={key}><input type="checkbox" disabled={!dates.includes(eventId)}
                    aria-label={[name, label, duty].join(" · ")} checked={included(slot)}
                    onChange={change => {
                      const next = new Set(excludedSlots);
                      if (change.currentTarget.checked) next.delete(key);
                      else next.add(key);
                      setExcludedSlots(next);
                      setPreview(undefined);
                    }} /><span data-no-translate>{duty}</span></label>;
                })}
                </li>;
              })}</ul>
            </li>;
          })}</ul>
        </details>}
        <label>Subject<input ref={titleField} required maxLength={120} value={title} onFocus={() => { placeholderTarget.current = "subject"; }}
          onChange={(change) => { setTitle(change.target.value); setPreview(undefined); }} /></label>
        <label>Message<textarea ref={bodyField} required maxLength={2000} value={body} onFocus={() => { placeholderTarget.current = "message"; }}
          onChange={(change) => { setBody(change.target.value); setPreview(undefined); }} /></label>
        <div className="event-staff-email-selection" role="group" aria-label={translate("events.staffMailFormat")}>
          <button className="button button-secondary" type="button" onClick={() => insertInComposer("message", "bold")}><strong>{translate("events.staffMailBold")}</strong></button>
          <button className="button button-secondary" type="button" onClick={() => insertInComposer("message", "italic")}><em>{translate("events.staffMailItalic")}</em></button>
          <button className="button button-secondary" type="button" onClick={() => insertInComposer("message", "bullet")}>{translate("events.staffMailBullet")}</button>
          <button className="button button-secondary" type="button" onClick={() => insertInComposer("message", "link")}>{translate("events.staffMailLink")}</button>
        </div>
        <div className="event-staff-email-selection" role="group" aria-label={translate("events.staffMailPlaceholders")}>
          <small>{translate("events.staffMailPlaceholders")}</small>
          <button className="button button-secondary" type="button" onClick={() => insertInComposer(placeholderTarget.current, "firstName")}>{translate("events.staffMailFirstName")}</button>
          <button className="button button-secondary" type="button" onClick={() => insertInComposer(placeholderTarget.current, "lastName")}>{translate("events.staffMailLastName")}</button>
        </div>
        <label><input type="checkbox" checked={includeAgendaLinks} onChange={(change) => { setIncludeAgendaLinks(change.target.checked); setPreview(undefined); }} /> Include signed-in run-sheet links</label>
        <label><input type="checkbox" checked={includeAttachmentLinks} onChange={(change) => { setIncludeAttachmentLinks(change.target.checked); setPreview(undefined); }} /> Include signed-in event attachment links</label>
        {!confirmedOnly && <label><input type="checkbox" checked={includeDutyLinks} onChange={change => {
          setIncludeDutyLinks(change.currentTarget.checked); setPreview(undefined);
        }} /> {({
          en: "Include response links for pending Smart-Church duties",
          de: "Antwortlinks für offene Dienstanfragen in Smart-Church einfügen",
          fr: "Inclure les liens de réponse aux demandes de service en attente dans Smart-Church",
          it: "Includi i link per rispondere alle richieste di servizio in sospeso in Smart-Church",
        })[getActiveLanguage()]}</label>}
        <label><input type="checkbox" checked={includeDuties} onChange={change => {
          setIncludeDuties(change.currentTarget.checked); setPreview(undefined);
        }} /> {mixed ? mixedLabel : confirmedOnly ? confirmedLabel : scopedDuties ? ({
          en: "Include only the selected unanswered duties",
          de: "Nur ausgewählte unbeantwortete Dienstanfragen einfügen",
          fr: "Inclure uniquement les demandes sélectionnées sans réponse",
          it: "Includi solo le richieste selezionate senza risposta",
        })[getActiveLanguage()] : ({
          en: "Include each recipient’s own duties and response status",
          de: "Eigene Dienste und Antwortstatus pro Person einfügen",
          fr: "Inclure les services et le statut de réponse de chaque destinataire",
          it: "Includi i servizi e lo stato della risposta di ciascun destinatario",
        })[getActiveLanguage()]}</label>
        <label><input type="checkbox" checked={includeSongList} onChange={change => {
          setIncludeSongList(change.currentTarget.checked); setPreview(undefined);
        }} /> {translate("events.staffMailIncludeSongList")}</label>
      </fieldset>
      {(addedDates || changedDuties || removedDates || removedRecipients.size > 0 || removedEvents.size > 0) && <div className="staff-email-removed" role="alert">
        {addedDates && <p>{{
          en: "New assignments on additional dates are unchecked. Review each recipient’s dates before previewing.",
          de: "Neue Einsätze an zusätzlichen Terminen sind nicht ausgewählt. Prüfe die Termine je Empfänger vor der Vorschau.",
          fr: "Les nouvelles affectations à d’autres dates sont décochées. Vérifiez les dates de chaque destinataire avant l’aperçu.",
          it: "Gli incarichi in date aggiuntive sono deselezionati. Controlla le date di ogni destinatario prima dell’anteprima."
        }[getActiveLanguage()]}</p>}
        {changedDuties && <p>{{
          en: "Duties or responses changed. Review the selected duties. New or moved positions are unchecked.",
          de: "Dienste oder Antworten wurden geändert. Prüfe die Auswahl. Neue oder verschobene Dienste sind nicht ausgewählt.",
          fr: "Les services ou réponses ont changé. Vérifiez la sélection. Les postes nouveaux ou déplacés sont décochés.",
          it: "Incarichi o risposte modificati. Controlla la selezione. I posti nuovi o spostati sono deselezionati."
        }[getActiveLanguage()]}</p>}
        {reviewDatesByPerson.size > 0 && <div className="staff-email-changed-dates">
          {personIds.flatMap(id => selectedEvents.map(item => {
            const key = dateKey(id, item.id);
            if (!reviewDatesByPerson.has(key) || !duties.get(id)?.has(item.id)) return null;
            return <button key={key} type="button" className="button button-quiet" data-no-translate onClick={() => {
              focusRecipientDate(key, true);
            }}>{recipientName(id)} · {eventLabel(item)}</button>;
          }))}
        </div>}
        {removedDates && <p>{({
          en: "Some volunteers are no longer assigned on selected dates. Review their remaining dates.",
          de: "Einige Freiwillige sind an ausgewählten Terminen nicht mehr eingeteilt. Prüfe ihre übrigen Termine.",
          fr: "Certains bénévoles ne sont plus affectés aux dates choisies. Vérifiez leurs dates restantes.",
          it: "Alcuni volontari non sono più assegnati alle date scelte. Verifica le date rimanenti."
        })[getActiveLanguage()]}</p>}
        {removedEvents.size > 0 && <p>{({
          en: "Unavailable events were removed. Review the remaining dates.",
          de: "Nicht verfügbare Termine wurden entfernt. Prüfe die übrigen Termine.",
          fr: "Les événements indisponibles ont été retirés. Vérifiez les dates restantes.",
          it: "Gli eventi non disponibili sono stati rimossi. Verifica le date rimaste."
        })[getActiveLanguage()]} ({removedEvents.size})</p>}
        {removedRecipients.size > 0 && <p>{({
          en: "Staffing changed. Recipients no longer assigned were removed. Review the remaining selection.",
          de: "Die Einteilung wurde geändert. Nicht mehr eingeteilte Empfänger wurden entfernt. Prüfe die Auswahl.",
          fr: "Les affectations ont changé. Les personnes sans affectation ont été retirées. Vérifiez la sélection.",
          it: "Gli incarichi sono cambiati. I destinatari senza incarico sono stati rimossi. Verifica la selezione."
        })[getActiveLanguage()]} ({removedRecipients.size})</p>}
        <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => { setRemovedRecipients(new Set()); setRemovedEvents(new Set()); setRemovedDates(false); setChangedDuties(false); setAddedDates(false); setReviewDatesByPerson(new Set()); }}>
          {{en:"Selection reviewed", de:"Auswahl geprüft", fr:"Sélection vérifiée", it:"Selezione verificata"}[getActiveLanguage()]}
        </button>
      </div>}
      {needsDate && <p role="alert">{datePrompt}</p>}
      {needsDuty && <p role="alert">{mixed ? ({ en: "Select a duty for each date.", de: "Pro Termin einen Dienst auswählen.", fr: "Sélectionnez un service par date.", it: "Seleziona un turno per data." })[getActiveLanguage()] : confirmedOnly ? ({ en: "Select a confirmed duty for each date.", de: "Für jeden Termin einen bestätigten Dienst auswählen.", fr: "Sélectionnez un service confirmé par date.", it: "Seleziona un turno confermato per data." })[getActiveLanguage()] : ({
        en: "Choose at least one pending duty for each selected date in the recipient review.",
        de: "Wähle in der Empfängerliste für jeden ausgewählten Termin mindestens eine offene Anfrage.",
        fr: "Choisissez au moins un service en attente pour chaque date sélectionnée dans la liste des destinataires.",
        it: "Scegli almeno un servizio in attesa per ogni data selezionata nell’elenco dei destinatari.",
      })[getActiveLanguage()]}</p>}
      <button className="button button-secondary" type="submit" disabled={busy || reviewRoster || needsDate || needsDuty || !personIds.length || !title.trim() || !body.trim()}>Preview email</button>
      {confirmedPreview && <section aria-label="Email preview">
        <p>{confirmedPreview.emailConfigured
          ? (deliveries ? personIds.length - missing.length : confirmedPreview.emailEligibleCount) + " of " + personIds.length + " selected staff can receive email."
          : "Email delivery is unavailable for this location."}</p>
        {confirmedPreview.emailConfigured && missing.length > 0 && <div role="status">
          <strong>Cannot receive this email</strong>
          <ul>{missing.map(id => <li key={id} data-no-translate>{recipientName(id)}</li>)}</ul>
          <button className="button button-secondary" type="button" disabled={busy}
            onClick={() => changeRecipients(missing, false)}>Remove unavailable recipients</button>
        </div>}
        {confirmedPreview.emailConfigured && deliveries && deliveries.length > 0 && <details>
          <summary>Review planned emails ({selectedCheck ? reviewedEmails.length + " / " : ""}{deliveries.length})</summary>
          {linkChecks.length > 0 && <label>{reviewLinks}
            <select disabled={busy} value={selectedCheck?.key ?? ""} onChange={event => setLinkFilter(event.currentTarget.value)}>
              <option value="">{allEmails} ({deliveries.length})</option>
              {linkChecks.map(check => <option key={check.key} value={check.key}>{check.label} ({check.rows.length})</option>)}
            </select>
            <small>{reviewOnly}</small>
          </label>}
          <ul>{reviewedEmails.map((row, index) => <li key={row.contactId + ":" + index}>
            <strong data-no-translate>{recipientName(row.contactId)}</strong>{" "}
            {deliveries.length > 1 && <button type="button" className="button button-secondary"
              disabled={busy || confirmedPreview.sampleContactId === row.contactId}
              aria-label={showSample + " · " + recipientName(row.contactId)}
              onClick={() => void submit(false, row.contactId)}>{showSample}</button>}
            {row.eventIds?.map(id => {
              const selectedEvent = selectedEvents.find(candidate => candidate.id === id);
              if (!selectedEvent || !duties.get(row.contactId)?.has(id)) return null;
              const link = row.eventLinks?.find(item => item.eventId === id);
              if (selectedCheck && (!link || !missingContent(selectedCheck.key, link))) return null;
              return <div key={id}><button type="button" className="staffing-person-link" disabled={busy} data-no-translate
                aria-label={[review, recipientName(row.contactId), eventLabel(selectedEvent)].join(" · ")}
                onClick={() => focusRecipientDate(dateKey(row.contactId, id))}>{eventLabel(selectedEvent)}</button>{linkSummary(row, id)}
                {eventChoices.get(row.contactId)?.includes(id) && <button type="button" className="button button-quiet staff-preview-remove-date"
                  disabled={busy} aria-label={[omitDate, recipientName(row.contactId), eventLabel(selectedEvent)].join(" · ")}
                  onClick={event => {
                    const previewButton = event.currentTarget.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
                    changeEventRecipients(id, [row.contactId], false);
                    requestAnimationFrame(() => {
                      if (previewButton?.isConnected && !previewButton.disabled) previewButton.focus();
                      else composer.current?.querySelector<HTMLElement>("summary")?.focus();
                    });
                  }}>{omitDate}</button>}
              </div>;
            })}
            {includeAgendaLinks && <span> · Run sheets ({row.agendaLinkCount})</span>}
            {includeAttachmentLinks && <span> · Attachment links ({row.attachmentLinkCount})</span>}
            {includeSongList && <span> · Songs ({row.songListCount})</span>}
          </li>)}</ul>
        </details>}
        {includeAgendaLinks && <p>{confirmedPreview.agendaLinkCount ?? 0} run-sheet links per recipient at most. Each recipient gets links for their own assignments. Signing in is required.</p>}
        {includeAttachmentLinks && <p>{confirmedPreview.attachmentLinkCount ?? 0} event attachment links per recipient at most, only for files they can view. Signing in is required.</p>}
        {includeSongList && <p>{translate("events.staffMailSongListCount").replace("{count}", String(confirmedPreview.songListCount ?? 0))}</p>}
        {deliveries && deliveries.length > 1 && <label>
          {({ en: "Preview email for", de: "E-Mail-Vorschau für", fr: "Aperçu du courriel pour", it: "Anteprima email per" })[getActiveLanguage()]}
          <select disabled={busy} value={confirmedPreview.sampleContactId}
            onChange={change => void submit(false, change.currentTarget.value)}>
            {deliveries.map(row => <option key={row.contactId} value={row.contactId}>{recipientName(row.contactId)}</option>)}
          </select>
        </label>}
        {confirmedPreview.sampleContactId && <p>Sample for <span data-no-translate>{recipientName(confirmedPreview.sampleContactId)}</span></p>}
        <strong>{confirmedPreview.sampleEmail.subject}</strong>
        {confirmedPreview.sampleEmail.html ? <>
          <iframe className="event-staff-email-preview" sandbox="" referrerPolicy="no-referrer" srcDoc={confirmedPreview.sampleEmail.html}
            title={translate("events.staffMailFormattedPreview")} />
          <details><summary>{translate("events.staffMailPlainPreview")}</summary>
            <p style={{ whiteSpace: "pre-wrap" }}>{confirmedPreview.sampleEmail.text}</p>
          </details>
        </> : <p style={{ whiteSpace: "pre-wrap" }}>{confirmedPreview.sampleEmail.text}</p>}
        <button className="button button-primary" type="button" disabled={busy || !confirmedPreview.emailConfigured || !confirmedPreview.emailEligibleCount || !confirmedPreview.previewToken}
          onClick={() => void submit(true)}>Queue email</button>
      </section>}
    </form>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
  </details>;
}
