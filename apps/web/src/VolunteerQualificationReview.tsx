import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Contact } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";

export type VolunteerQualification = {
  id: string;
  name: string;
  category: string;
  active: boolean;
  contactIds: string[];
  expirations?: Record<string, string>;
  requiresVerification?: boolean;
  verifiedContactIds?: string[];
};

export function useVolunteerQualifications(departmentId: string, accountId: string | undefined, canManage: boolean, revision: number) {
  const scope = useMemo(() => ({ departmentId, accountId, canManage, revision }), [departmentId, accountId, canManage, revision]);
  const active = useRef<typeof scope | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ scope: typeof scope; items: VolunteerQualification[]; failed: boolean }>();
  const reload = useCallback(async () => {
    if (!scope.canManage || active.current !== scope) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setState(undefined);
    try {
      const response = await fetch("/api/events/volunteer-qualifications", {
        headers: { "x-department-id": scope.departmentId }, signal: controller.signal,
      });
      const items = await response.json();
      if (!response.ok || !Array.isArray(items)) throw new Error("Qualification list unavailable");
      if (!controller.signal.aborted) setState({ scope, items, failed: false });
    } catch {
      if (!controller.signal.aborted) setState({ scope, items: [], failed: true });
    }
  }, [scope]);
  useEffect(() => {
    active.current = scope;
    void reload();
    return () => {
      active.current = null;
      pending.current?.abort();
    };
  }, [scope, reload]);
  const current = state?.scope === scope ? state : undefined;
  return { items: current?.items ?? [], failed: current?.failed, reload };
}

export function QualificationLoadAlert({ retry }: { retry: () => void }) {
  return <p role="alert" className="qualification-manager-error">
    {({ en: "Volunteer qualifications could not be checked.", de: "Qualifikationen konnten nicht geprüft werden.", fr: "Impossible de vérifier les qualifications.", it: "Impossibile verificare le qualifiche." })[getActiveLanguage()]}{" "}
    <button type="button" className="button button-secondary" onClick={() => retry()}>{translate("events.tryAgain")}</button>
  </p>;
}

export function RoleQualificationPicker({ role, required, qualifications, ready, onChange }: {
  role: string; required: string[]; qualifications: VolunteerQualification[]; ready: boolean;
  onChange: (ids: string[]) => void;
}) {
  const active = qualifications.filter(item => item.active);
  const missing = required.filter(id => !active.some(item => item.id === id));
  const [label, unavailable, remove, pending] = {
    en: ["Required qualifications for", "Unavailable requirements", "Remove unavailable requirements", "Requirements cannot be checked yet"],
    de: ["Erforderliche Qualifikationen für", "Nicht verfügbare Anforderungen", "Nicht verfügbare Anforderungen entfernen", "Anforderungen können noch nicht geprüft werden"],
    fr: ["Qualifications requises pour", "Exigences indisponibles", "Retirer les exigences indisponibles", "Vérification des exigences en attente"],
    it: ["Qualifiche richieste per", "Requisiti non disponibili", "Rimuovi requisiti non disponibili", "Verifica dei requisiti in attesa"],
  }[getActiveLanguage()];
  if (!ready) return required.length ? <small className="role-qualification-warning" role="status">{pending} ({required.length})</small> : null;
  return <>
    {active.length > 0 && <select multiple aria-label={label + " " + role} value={required}
      onChange={event => onChange([...Array.from(event.currentTarget.selectedOptions, option => option.value), ...missing])}>
      {active.map(item => <option key={item.id} value={item.id}>{[item.category, item.name].filter(Boolean).join(" · ")}</option>)}
    </select>}
    {missing.length > 0 && <div className="role-qualification-warning" role="alert">
      <small>{unavailable} ({missing.length}) · <bdi data-no-translate>{role}</bdi></small>
      <button type="button" className="button" aria-label={remove + " · " + role} onClick={() => onChange(required.filter(id => !missing.includes(id)))}>{remove}</button>
    </div>}
  </>;
}

export function hasQualifications(contactId: string, requiredIds: string[], qualifications: VolunteerQualification[], eventDate: string) {
  return requiredIds.every(id => !qualificationIssue(contactId, qualifications.find(item => item.id === id), eventDate));
}

export function qualificationIssue(contactId: string, qualification: VolunteerQualification | undefined, eventDate: string) {
  if (!qualification?.active) return "unavailable";
  if (!qualification.contactIds.includes(contactId)) return "missing";
  const expiration = qualification.expirations?.[contactId];
  if (expiration && expiration < eventDate) return "expired";
  if (qualification.requiresVerification && !qualification.verifiedContactIds?.includes(contactId)) return "verification";
}

type Status = "expired" | "expiring" | "verification";
const statusLabels: Record<Status, string> = {
  expired: "Expired", expiring: "Expiring soon", verification: "Verification required",
};

export function VolunteerQualificationReview({ qualifications, contacts, today, onReview }: {
  qualifications: VolunteerQualification[];
  contacts: Contact[];
  today: string;
  onReview: (qualificationId: string, contactId: string, status: Status) => void;
}) {
  const [filter, setFilter] = useState<Status | "all">("all");
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(25);
  const end = new Date(Date.parse(today + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const members = new Map(contacts.filter(person => person.status === "member" && !person.archivedAt).map(person => [person.id, person]));
  const query = search.trim().toLocaleLowerCase();
  const rows = qualifications.filter(qualification => qualification.active).flatMap(qualification => {
    const verified = new Set(qualification.verifiedContactIds);
    return qualification.contactIds.flatMap(contactId => {
      const person = members.get(contactId);
      if (!person) return [];
      const personName = [person.firstName, person.lastName].filter(Boolean).join(" ");
      const matches = [personName, qualification.name, qualification.category].some(value => value.toLocaleLowerCase().includes(query));
      if (!matches) return [];
      const expiresOn = qualification.expirations?.[contactId];
      const statuses: Status[] = [];
      if (expiresOn && expiresOn < today) statuses.push("expired");
      else if (expiresOn && expiresOn <= end) statuses.push("expiring");
      if (qualification.requiresVerification && !verified.has(contactId)) statuses.push("verification");
      return statuses.length && (filter === "all" || statuses.includes(filter))
        ? [{ contactId, personName, qualification, expiresOn, statuses }] : [];
    });
  }).sort((a, b) => Number(b.statuses.includes("expired")) - Number(a.statuses.includes("expired"))
    || (a.expiresOn ?? "9999-12-31").localeCompare(b.expiresOn ?? "9999-12-31")
    || a.personName.localeCompare(b.personName) || a.qualification.name.localeCompare(b.qualification.name));
  const dateFormat = new Intl.DateTimeFormat(getActiveLanguage(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

  return <details className="qualification-verification">
    <summary>Qualifications needing attention</summary>
    <div className="qualification-review-controls">
      <label>Status<select value={filter} onChange={event => { setFilter(event.currentTarget.value as typeof filter); setLimit(25); }}>
        <option value="all">All statuses</option>
        {Object.entries(statusLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
      </select></label>
      <label>Expiration window<select value={days} onChange={event => { setDays(Number(event.currentTarget.value)); setLimit(25); }}>
        {[14, 30, 90].map(value => <option key={value} value={value}>Next {value} days</option>)}
      </select></label>
      <label>Find a qualification or volunteer<input type="search" value={search} onChange={event => { setSearch(event.currentTarget.value); setLimit(25); }} /></label>
    </div>
    {!rows.length && <p>No qualifications match this review.</p>}
    {rows.length > 0 && <ul className="qualification-review-list">
      {rows.slice(0, limit).map(({ contactId, personName, qualification, expiresOn, statuses }) => <li key={qualification.id + ":" + contactId}>
        <div><strong>{personName}</strong><span>{qualification.name} · {qualification.category}</span>
          {expiresOn && <span>Expires {dateFormat.format(new Date(expiresOn + "T00:00:00Z"))}</span>}
        </div>
        <div>{statuses.map(status => <button key={status} className="button button-secondary" type="button"
          aria-label={`${statusLabels[status]} · ${personName} · ${qualification.name}`}
          onClick={() => onReview(qualification.id, contactId, status)}>{statusLabels[status]}</button>)}</div>
      </li>)}
    </ul>}
    {rows.length > limit && <button className="button button-secondary" type="button" onClick={() => setLimit((current) => current + 25)}>Show more qualifications</button>}
  </details>;
}
