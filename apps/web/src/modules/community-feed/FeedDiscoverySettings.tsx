import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleSettingsContext } from "../../module-registry";
import { normalizeExternalFeedOrigin } from "./ExternalFeedSubscriptions";
import "./community-feed-details.css";

type Scope = Pick<ModuleSettingsContext, "departmentId" | "csrfToken">;
type Site = { origin: string; label: string };
type Group = { id: string; name: string };
type Recommendations = { sites: Site[]; groupIds: string[] };
type Settings = Recommendations & { revision: number; groups: Group[] };

const route = "/api/modules/community-feed/discovery/settings";
const siteLimit = 12;
const groupLimit = 20;
const labelLimit = 80;
const originLimit = 512;
const emptyRecommendations: Recommendations = { sites: [], groupIds: [] };

function recommendedOrigin(value: string) {
  const trimmed = value.trim();
  if (!/^https:\/\/[^/?#@\\\s]+\/?$/i.test(trimmed)) return null;
  const origin = normalizeExternalFeedOrigin(trimmed);
  return origin && origin.length <= originLimit ? origin : null;
}

function move<T>(items: T[], index: number, direction: -1 | 1) {
  const next = [...items];
  [next[index], next[index + direction]] = [next[index + direction], next[index]];
  return next;
}

function normalized({ sites, groupIds }: Recommendations): Recommendations {
  return { sites: sites.map(({ origin, label }) => ({ origin, label: label.trim() })), groupIds };
}

async function readSettings(response: Response, fallback: string): Promise<Settings> {
  const result = await response.json().catch(() => null) as Partial<Settings> & { error?: string } | null;
  if (!response.ok || !result || !Number.isSafeInteger(result.revision) || Number(result.revision) < 0
    || !Array.isArray(result.sites) || !Array.isArray(result.groupIds) || !Array.isArray(result.groups)) {
    throw new Error(result?.error || fallback);
  }
  return result as Settings;
}

function OrderActions({ index, count, name, onMove, onRemove }: {
  index: number;
  count: number;
  name: string;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const item = `${name} (position ${index + 1})`;
  return <div className="form-actions">
    <button className="button button-secondary" type="button" disabled={index === 0}
      aria-label={`Move ${item} up`} onClick={() => onMove(-1)}>Up</button>
    <button className="button button-secondary" type="button" disabled={index === count - 1}
      aria-label={`Move ${item} down`} onClick={() => onMove(1)}>Down</button>
    <button className="button button-secondary" type="button" aria-label={`Remove ${item}`} onClick={onRemove}>Remove</button>
  </div>;
}

function LocationFeedDiscoverySettings({ departmentId, csrfToken }: Scope) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Recommendations>(emptyRecommendations);
  const [groupChoice, setGroupChoice] = useState("");
  const [originInput, setOriginInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const requestScope = useRef<AbortController | null>(null);
  const pendingSave = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    requestScope.current = controller;
    setLoading(true);
    setError("");
    void fetch(route, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(response => readSettings(response, "Could not load Feed recommendations."))
      .then(data => {
        if (controller.signal.aborted) return;
        setSettings(data);
        setDraft(normalized(data));
        setGroupChoice("");
        setOriginInput("");
        setLabelInput("");
        setConflict(false);
        setSaved(false);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load Feed recommendations.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, reload]);

  const normalizedDraft = normalized(draft);
  const dirty = Boolean(settings && JSON.stringify(normalized(settings)) !== JSON.stringify(normalizedDraft));
  const availableGroups = settings?.groups.filter(group => !draft.groupIds.includes(group.id)) ?? [];
  const groupNames = new Map(settings?.groups.map(group => [group.id, group.name]));
  const groupAvailable = draft.groupIds.length < groupLimit && availableGroups.some(group => group.id === groupChoice);
  const origin = recommendedOrigin(originInput);
  const duplicateSite = Boolean(origin && draft.sites.some(site => site.origin === origin));
  const canAddSite = Boolean(origin && labelInput.trim() && !duplicateSite && draft.sites.length < siteLimit);
  const busy = loading || saving;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = requestScope.current;
    if (!settings || !dirty || busy || conflict || pendingSave.current || !controller || controller.signal.aborted) return;
    pendingSave.current = true;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const response = await fetch(route, {
        method: "PUT", cache: "no-store", signal: controller.signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ expectedRevision: settings.revision, ...normalizedDraft }),
      });
      if (controller.signal.aborted) return;
      if (response.status === 409) {
        setConflict(true);
        setError("Recommendations changed elsewhere. Reload the saved settings before saving again.");
        return;
      }
      const data = await readSettings(response, "Could not save Feed recommendations.");
      if (controller.signal.aborted) return;
      setSettings(data);
      setDraft(normalized(data));
      setSaved(true);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save Feed recommendations.");
    } finally {
      pendingSave.current = false;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return <section className="community-feed-edit-settings" aria-label="Feed recommendations" aria-busy={busy}>
    <h3>Feed recommendations</h3>
    <p>Suggest local groups and external websites to people browsing Community Feed.</p>
    {loading && <p role="status">Loading Feed recommendations…</p>}
    {error && <p role="alert">{error}</p>}
    {(conflict || (!settings && error)) && <button className="button button-secondary" type="button" disabled={busy}
      onClick={() => setReload(value => value + 1)}>Reload saved recommendations</button>}
    {settings && <form className="community-post-edit-form" noValidate onSubmit={event => void save(event)}>
      <fieldset disabled={busy || conflict}>
        <legend>Recommended local groups</legend>
        {draft.groupIds.length ? <ol className="community-upcoming-list">
          {draft.groupIds.map((id, index) => {
            const name = groupNames.get(id) ?? "Unavailable group";
            return <li className="community-upcoming-item" key={id}>
              <strong>{name}</strong>
              <OrderActions index={index} count={draft.groupIds.length} name={name}
                onMove={direction => setDraft(value => ({ ...value, groupIds: move(value.groupIds, index, direction) }))}
                onRemove={() => setDraft(value => ({ ...value, groupIds: value.groupIds.filter(groupId => groupId !== id) }))} />
            </li>;
          })}
        </ol> : <p>No local groups are recommended.</p>}
        <label>Group to recommend
          <select value={groupChoice} disabled={draft.groupIds.length >= groupLimit || !availableGroups.length}
            onChange={event => setGroupChoice(event.target.value)}>
            <option value="">{availableGroups.length ? "Choose an active group" : "No other active groups available"}</option>
            {availableGroups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button className="button button-secondary" type="button" disabled={!groupAvailable} onClick={() => {
          setDraft(value => ({ ...value, groupIds: [...value.groupIds, groupChoice] }));
          setGroupChoice("");
        }}>Add group</button>
        {draft.groupIds.length >= groupLimit && <p role="status">You can recommend up to 20 groups.</p>}
      </fieldset>

      <fieldset disabled={busy || conflict}>
        <legend>Recommended external websites</legend>
        {draft.sites.length ? <ol className="community-upcoming-list">
          {draft.sites.map((site, index) => <li key={site.origin} className="community-upcoming-item">
            <div><strong>{site.label}</strong><p>{site.origin}</p></div>
            <OrderActions index={index} count={draft.sites.length} name={site.label}
              onMove={direction => setDraft(value => ({ ...value, sites: move(value.sites, index, direction) }))}
              onRemove={() => setDraft(value => ({ ...value, sites: value.sites.filter(item => item.origin !== site.origin) }))} />
          </li>)}
        </ol> : <p>No external websites are recommended.</p>}
        <label>Website address
          <input type="url" value={originInput} maxLength={originLimit} placeholder="https://community.example"
            disabled={draft.sites.length >= siteLimit} onChange={event => setOriginInput(event.target.value)} />
        </label>
        <label>Website label
          <input value={labelInput} maxLength={labelLimit} disabled={draft.sites.length >= siteLimit}
            onChange={event => setLabelInput(event.target.value)} />
        </label>
        {originInput.trim() && !origin && <p role="status">Enter the HTTPS website address without a page path, query, or fragment.</p>}
        {duplicateSite && <p role="status">This website is already recommended.</p>}
        <button className="button button-secondary" type="button" disabled={!canAddSite} onClick={() => {
          if (!origin) return;
          setDraft(value => ({ ...value, sites: [...value.sites, { origin, label: labelInput.trim() }] }));
          setOriginInput("");
          setLabelInput("");
        }}>Add website</button>
        {draft.sites.length >= siteLimit && <p role="status">You can recommend up to 12 websites.</p>}
      </fieldset>

      <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={busy || conflict || !dirty}>
          {saving ? "Saving…" : "Save recommendations"}
        </button>
      </div>
      {saved && !dirty && <p role="status">Feed recommendations saved.</p>}
    </form>}
  </section>;
}

export function FeedDiscoverySettings(props: Scope) {
  return <LocationFeedDiscoverySettings key={props.departmentId} {...props} />;
}
