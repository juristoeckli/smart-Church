import { useEffect, useRef, useState, type FormEvent } from "react";
import { subscribeRealtime } from "../../realtime";

type LocalRole = { id: string; name: string; category?: string };
type SourceRole = { sourceServiceKey: string; name: string; category?: string; staffingRoleId: string | null };
type Review = { reviewToken: string; sourceRoles: SourceRole[]; localRoles: LocalRole[] };
type Change = Pick<SourceRole, "sourceServiceKey" | "staffingRoleId">;
type Props = { departmentId: string; csrfToken: string; t: (message: string) => string };

const endpoint = "/api/modules/sync/churchtools/event-staffing-role-mappings";
const pageSize = 25;
const maxChanges = 1000;

function displayName(role: { name: string; category?: string }) {
  return role.category ? `${role.name} · ${role.category}` : role.name;
}

export function EventStaffingRoleMappings({ departmentId, csrfToken, t }: Props) {
  const [review, setReview] = useState<Review | null>(null);
  const [draft, setDraft] = useState<Partial<Record<string, string | null>>>({});
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const scope = useRef<AbortController | null>(null);
  const active = useRef(false);
  const needsReview = useRef(false);
  const hasReview = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    const unsubscribe = subscribeRealtime("core:events:changed", event => {
      const path = (event.payload as { path?: string } | undefined)?.path;
      if (event.departmentId !== departmentId || typeof path !== "string" || !path.startsWith("/api/events/staffing-roles")) return;
      if (!hasReview.current && !active.current) return;
      needsReview.current = true;
      setStale(true);
    });
    return () => { controller.abort(); unsubscribe(); };
  }, [departmentId]);

  const changes: Change[] = review?.sourceRoles.flatMap(role => {
    const value = draft[role.sourceServiceKey];
    return value === undefined || value === role.staffingRoleId ? [] : [{ sourceServiceKey: role.sourceServiceKey, staffingRoleId: value }];
  }) ?? [];
  const search = query.trim().toLocaleLowerCase();
  const matchingRoles = review?.sourceRoles.filter(role => displayName(role).toLocaleLowerCase().includes(search)) ?? [];
  const localIds = new Set(review?.localRoles.map(role => role.id));

  async function request(method: "GET" | "PUT") {
    const signal = scope.current?.signal;
    if (!signal || signal.aborted || active.current || (method === "PUT" && (!review || stale || needsReview.current || !changes.length || changes.length > maxChanges))) return;
    active.current = true;
    needsReview.current = false;
    setBusy(true);
    setError("");
    setNotice("");
    if (method === "GET") {
      hasReview.current = false;
      setReview(null);
      setDraft({});
      setOffset(0);
      setStale(false);
    }
    try {
      const response = await fetch(endpoint, {
        method, signal, cache: "no-store",
        headers: { "x-department-id": departmentId, ...(method === "PUT" ? { "content-type": "application/json", "x-csrf-token": csrfToken } : {}) },
        ...(method === "PUT" && review ? { body: JSON.stringify({ reviewToken: review.reviewToken, mappings: changes }) } : {}),
      });
      if (signal.aborted) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        hasReview.current = false;
        setReview(null);
        setDraft({});
        setStale(false);
        setError("ChurchTools staffing role mapping is unavailable for this connection.");
        return;
      }
      if (!response.ok) {
        const failure = await response.json().catch(() => null) as { error?: unknown } | null;
        if (signal.aborted) return;
        if (response.status === 409 && method === "PUT") {
          needsReview.current = true;
          setStale(true);
          return;
        }
        if (typeof failure?.error === "string" && failure.error.trim()) {
          setError(failure.error);
          return;
        }
        throw new Error();
      }

      const result = await response.json() as Review;
      if (signal.aborted) return;
      if (typeof result.reviewToken !== "string" || !result.reviewToken || !Array.isArray(result.sourceRoles) || !Array.isArray(result.localRoles)) throw new Error();
      hasReview.current = true;
      setReview(result);
      setDraft({});
      setStale(needsReview.current);
      setOffset(current => Math.min(current, Math.max(0, (Math.ceil(result.sourceRoles.length / pageSize) - 1) * pageSize)));
      if (method === "PUT") setNotice("Staffing role mappings saved.");
    } catch {
      if (!signal.aborted) setError(method === "GET" ? "Could not verify ChurchTools staffing roles. Check the connection and try again."
        : "Could not save staffing role mappings. Try again.");
    } finally {
      active.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void request("PUT");
  }

  return <section className="directory-card sync-settings-card">
    <div className="directory-heading">
      <div><h2>{t("ChurchTools staffing role mappings")}</h2>
        <p>{t("Link verified ChurchTools service roles to Smart-Church staffing roles so eligible members can follow changes to imported assignments.")}</p></div>
      <button type="button" className="button button-secondary" onClick={() => void request("GET")} disabled={busy}>
        {t(busy && !review ? "Verifying staffing roles…" : review || stale ? "Reload staffing roles" : "Review staffing roles")}
      </button>
    </div>
    {error && <p className="sync-feedback sync-feedback-error" role="alert">{t(error)}</p>}
    {stale && <p className="sync-feedback sync-feedback-error" role="alert">{t("The connection or available staffing roles changed. Reload staffing roles before saving.")}</p>}
    {notice && <p className="sync-feedback" role="status">{t(notice)}</p>}
    {review && (review.sourceRoles.length === 0 ? <p>{t("ChurchTools did not return any verified service roles.")}</p> : <form className="sync-connection-form" onSubmit={save}>
      <label>{t("Search ChurchTools staffing roles")}<input type="search" value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} /></label>
      {review.localRoles.length === 0 && <p>{t("Create an active staffing role in Services & events to link it here.")}</p>}
      {!matchingRoles.length && <p>{t("No staffing roles match this search.")}</p>}
      {matchingRoles.slice(offset, offset + pageSize).map(source => {
        const chosen = draft[source.sourceServiceKey] === undefined ? source.staffingRoleId : draft[source.sourceServiceKey];
        const sourceName = displayName(source);
        return <label key={source.sourceServiceKey}>
          <span data-no-translate>{sourceName}</span>
          <select value={chosen ?? ""} disabled={busy || stale} aria-label={`${t("Smart-Church staffing role")} · ${sourceName}`}
            onChange={event => setDraft(current => ({ ...current, [source.sourceServiceKey]: event.target.value || null }))}>
            <option value="">{t("No mapping")}</option>
            {source.staffingRoleId && !localIds.has(source.staffingRoleId) && <option value={source.staffingRoleId} disabled>{t("Mapped role unavailable")}</option>}
            {review.localRoles.map(role => <option value={role.id} key={role.id} data-no-translate>{displayName(role)}</option>)}
          </select>
        </label>;
      })}
      {matchingRoles.length > pageSize && <nav className="form-actions" aria-label={t("Staffing role mapping pages")}>
        <button className="button button-secondary" type="button" disabled={offset === 0} onClick={() => setOffset(current => current - pageSize)}>{t("Previous")}</button>
        <span>{offset + 1}–{Math.min(offset + pageSize, matchingRoles.length)} / {matchingRoles.length}</span>
        <button className="button button-secondary" type="button" disabled={offset + pageSize >= matchingRoles.length} onClick={() => setOffset(current => current + pageSize)}>{t("Next")}</button>
      </nav>}
      {changes.length > maxChanges && <p role="alert">{t("Change up to 1,000 staffing role mappings at a time.")}</p>}
      <div className="form-actions"><button type="submit" className="button button-primary" disabled={busy || stale || !changes.length || changes.length > maxChanges}>
        {t(busy ? "Saving mappings…" : "Save staffing role mappings")}
      </button></div>
    </form>)}
  </section>;
}
