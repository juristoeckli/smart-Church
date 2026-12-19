import { useEffect, useRef, useState } from "react";
import type { ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";
import { subscribeRealtime } from "./realtime";

type WatchMode = "off" | "instant" | "digest";
type RoleWatch = { id: string; name: string; category?: string | null; mode: WatchMode };
type WatchState = {
  key: string;
  roles: RoleWatch[];
  pending: Partial<Record<string, WatchMode>>;
  errors: Partial<Record<string, true>>;
};
type Scope = { key: string; controller: AbortController; revision: number; writes: Set<string>; refreshQueued: boolean; refresh: () => void };
const endpoint = "/api/events/staffing-role-subscriptions";
const modes = ["off", "instant", "digest"] as const;
const noRoles: RoleWatch[] = [];
const copy = {
  en: { heading: "Watch staffing roles", detail: "Choose how to get updates about each role across events.", off: "Off", instant: "Instant", digest: "Three-hour digest", saveError: "Could not update this role subscription. Try again." },
  de: { heading: "Dienstrollen abonnieren", detail: "Wähle, wie du Änderungen an diesen Rollen über mehrere Veranstaltungen hinweg erhältst.", off: "Aus", instant: "Sofort", digest: "Zusammenfassung alle drei Stunden", saveError: "Das Rollenabo konnte nicht geändert werden. Versuche es erneut." },
  fr: { heading: "Suivre les rôles de service", detail: "Choisissez comment recevoir les mises à jour de ces rôles pour les événements.", off: "Désactivé", instant: "Immédiat", digest: "Récapitulatif toutes les trois heures", saveError: "Impossible de mettre à jour le suivi de ce rôle. Réessayez." },
  it: { heading: "Segui i ruoli di servizio", detail: "Scegli come ricevere gli aggiornamenti di questi ruoli per gli eventi.", off: "Disattivato", instant: "Immediato", digest: "Riepilogo ogni tre ore", saveError: "Impossibile aggiornare l’iscrizione a questo ruolo. Riprova." },
};

function isWatchMode(value: unknown): value is WatchMode {
  return modes.some(mode => mode === value);
}

export function useEventStaffingSubscriptions(departmentId: string, accountId: string | undefined, csrfToken: string) {
  const key = accountId ? `${departmentId}:${accountId}` : "";
  const blank = (): WatchState => ({ key, roles: noRoles, pending: {}, errors: {} });
  const [state, setState] = useState(blank);
  const current = useRef<Scope | null>(null);

  useEffect(() => {
    if (!departmentId || !key) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const scope: Scope = { key, controller, revision: 0, writes: new Set(), refreshQueued: false, refresh: () => void load() };
    current.current = scope;
    setState(blank());

    async function load() {
      if (scope.writes.size) { scope.refreshQueued = true; return; }
      const revision = ++scope.revision;
      const activeRead = () => !signal.aborted && scope.revision === revision;
      try {
        const response = await fetch(endpoint, { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
        if (!activeRead()) return;
        if (!response.ok) { setState(blank()); return; }
        const body = await response.json() as { roles?: RoleWatch[] };
        if (!activeRead()) return;
        const eligible = new Map<string, RoleWatch>();
        for (const role of Array.isArray(body.roles) ? body.roles : []) {
          if (!role?.id || !role.name || !isWatchMode(role.mode)) continue;
          const id = role.id.toLowerCase();
          eligible.set(id, { ...role, id });
        }
        setState(existing => ({ ...existing, roles: [...eligible.values()] }));
      } catch {
        if (activeRead()) setState(blank());
      }
    }

    scope.refresh();
    window.addEventListener("focus", scope.refresh);
    const unsubscribe = subscribeRealtime("core:events:changed", event => {
      const path = (event.payload as { path?: string } | undefined)?.path;
      if (event.departmentId === departmentId && typeof path === "string" &&
        (path.startsWith("/api/events/staffing-roles") || path.startsWith("/api/events/staffing-categories"))) scope.refresh();
    });
    return () => {
      controller.abort();
      window.removeEventListener("focus", scope.refresh);
      unsubscribe();
    };
  }, [departmentId, key]);

  async function change(roleId: string, mode: WatchMode) {
    const scope = current.current;
    if (!key || scope?.key !== key || scope.controller.signal.aborted || scope.writes.has(roleId) || state.key !== key) return;
    const role = state.roles.find(item => item.id === roleId);
    if (!role || role.mode === mode) return;

    const signal = scope.controller.signal;
    scope.writes.add(roleId);
    scope.revision += 1;
    setState(previous => ({ ...previous, pending: { ...previous.pending, [roleId]: mode }, errors: { ...previous.errors, [roleId]: undefined } }));
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(roleId)}`, {
        method: "PUT", signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ mode }),
      });
      if (signal.aborted) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        scope.refreshQueued = true;
        setState(previous => ({ ...previous, roles: previous.roles.filter(item => item.id !== roleId) }));
        return;
      }
      if (!response.ok) throw new Error("Could not update role subscription");
      const result = await response.json() as { mode?: unknown };
      if (signal.aborted) return;
      if (!isWatchMode(result.mode)) throw new Error("Invalid role subscription response");
      const saved = result.mode;
      setState(previous => ({ ...previous, roles: previous.roles.map(item => item.id === roleId ? { ...item, mode: saved } : item) }));
    } catch {
      if (!signal.aborted) setState(previous => ({ ...previous, errors: { ...previous.errors, [roleId]: true } }));
    } finally {
      scope.writes.delete(roleId);
      if (!signal.aborted) {
        setState(previous => {
          const pending = { ...previous.pending };
          delete pending[roleId];
          return { ...previous, pending };
        });
        if (!scope.writes.size && scope.refreshQueued) {
          scope.refreshQueued = false;
          scope.refresh();
        }
      }
    }
  }

  return { ...(state.key === key ? state : blank()), change };
}

export function EventStaffingSubscriptions({ positionRoles, watch }: {
  positionRoles?: readonly Pick<ServicePosition, "name" | "staffingRoleId" | "watchableStaffingRoleId">[];
  watch: ReturnType<typeof useEventStaffingSubscriptions>;
}) {
  const [search, setSearch] = useState("");
  const [watching, setWatching] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const ids = new Set((positionRoles ?? []).flatMap(role => {
    const id = role.watchableStaffingRoleId ?? role.staffingRoleId;
    return role.name && id ? [id.toLowerCase()] : [];
  }));
  const eligible = positionRoles ? watch.roles.filter(role => ids.has(role.id)) : watch.roles;
  if (!eligible.length) return null;
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const terms = normalize(search).split(/\s+/);
  const roles = positionRoles ? eligible : !expanded ? [] : eligible.filter(role =>
    (!watching || role.mode !== "off" || watch.pending[role.id] !== undefined) &&
    terms.every(term => normalize(role.name + " " + (role.category ?? "")).includes(term)));
  const subscribed = eligible.filter(role => role.mode !== "off").length;
  const language = getActiveLanguage();
  const text = language === "de" || language === "fr" || language === "it" ? copy[language] : copy.en;

  return <details className={positionRoles ? "event-details-section" : "directory-card"}
    onToggle={positionRoles ? undefined : event => setExpanded(event.currentTarget.open)}>
    <summary>{positionRoles ? text.heading : <>
      {{ en: "My staffing alerts", de: "Meine Dienstbenachrichtigungen", fr: "Mes alertes de service", it: "I miei avvisi di servizio" }[language]} · {subscribed}
    </>}</summary>
    <p className="event-details-summary">{text.detail}</p>
    {!positionRoles && <div className="form-row">
      <label>{{ en: "Search roles or categories", de: "Dienste oder Kategorien suchen", fr: "Rechercher un service ou une catégorie", it: "Cerca ruoli o categorie" }[language]}
        <input type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} />
      </label>
      <label className="event-all-day-toggle">
        <input type="checkbox" checked={watching} onChange={event => setWatching(event.currentTarget.checked)} />
        {{ en: "Subscribed only", de: "Nur abonnierte Dienste", fr: "Mes abonnements uniquement", it: "Solo iscrizioni attive" }[language]}
      </label>
    </div>}
    {expanded && !roles.length && <p role="status">{{ en: "No matching roles.", de: "Keine passenden Dienste.", fr: "Aucun service correspondant.", it: "Nessun ruolo corrispondente." }[language]}</p>}
    <div className="form-row">
      {roles.map(role => <div key={role.id}>
        <label><span data-no-translate>{role.name}{role.category ? ` · ${role.category}` : ""}</span>
          <select disabled={watch.pending[role.id] !== undefined} value={watch.pending[role.id] ?? role.mode}
            onChange={event => { const value = event.target.value; if (isWatchMode(value)) void watch.change(role.id, value); }}>
            {modes.map(mode => <option value={mode} key={mode}>{text[mode]}</option>)}
          </select>
        </label>
        {watch.errors[role.id] && <p role="alert">{text.saveError}</p>}
      </div>)}
    </div>
  </details>;
}
