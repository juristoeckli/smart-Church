import { useEffect, useState, type FormEvent } from "react";

const modes = [
  ["", "Location members (legacy)"],
  ["public", "Public"],
  ["internal", "Internal"],
  ["restricted", "Restricted"],
  ["hidden", "Hidden"],
] as const;
type Visibility = Exclude<(typeof modes)[number][0], ""> | null;
type Viewer = { userId: string; name: string };
type Settings = { visibility: Visibility; viewers: Viewer[]; localOverride: boolean; sourceVisibility: Visibility; contactLeaderEnabled?: boolean };

export function GroupVisibilitySettings({ groupId, departmentId, csrfToken, status }: {
  groupId: string; departmentId: string; csrfToken: string; status: string;
}) {
  return <details className="groups-map-editor">
    <summary>Group visibility</summary>
    <VisibilityEditor groupId={groupId} departmentId={departmentId} csrfToken={csrfToken} status={status} />
  </details>;
}

function VisibilityEditor({ groupId, departmentId, csrfToken, status }: {
  groupId: string; departmentId: string; csrfToken: string; status: string;
}) {
  const endpoint = "/api/groups/" + groupId + "/visibility";
  const [snapshot, setSnapshot] = useState<Settings | null>(null);
  const [visibility, setVisibility] = useState<Visibility>(null);
  const [localOverride, setLocalOverride] = useState(false);
  const [contactLeaderEnabled, setContactLeaderEnabled] = useState(false);
  const [viewers, setViewers] = useState<Viewer[]>([]);
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState<Viewer[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [candidateError, setCandidateError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [conflict, setConflict] = useState(false);

  function apply(settings: Settings) {
    setSnapshot(settings);
    setVisibility(settings.visibility);
    setLocalOverride(settings.localOverride);
    setContactLeaderEnabled(settings.contactLeaderEnabled ?? false);
    setViewers(settings.viewers);
  }

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError("");
    setInfo("");
    setConflict(false);
    void (async () => {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, headers: { "x-department-id": departmentId } });
        if (!response.ok) throw new Error("Could not load group visibility.");
        const settings: Settings = await response.json();
        if (!controller.signal.aborted) apply(settings);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load group visibility.");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    })();
    return () => controller.abort();
  }, [endpoint, departmentId, revision]);

  const hasSource = snapshot?.sourceVisibility != null;
  const followingSource = hasSource && !localOverride;
  const displayedVisibility = followingSource ? snapshot.sourceVisibility : visibility;
  const usesViewers = displayedVisibility === "restricted" || displayedVisibility === "hidden"
    || (status === "draft" && (displayedVisibility === "public" || displayedVisibility === "internal"));
  useEffect(() => {
    if (!usesViewers) return;
    const controller = new AbortController();
    setLoadingCandidates(true);
    setCandidateError("");
    setCandidates([]);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const url = endpoint + "/candidates?" + new URLSearchParams({ q: search.trim() });
          const response = await fetch(url, { signal: controller.signal, headers: { "x-department-id": departmentId } });
          if (!response.ok) throw new Error("Could not find accounts.");
          const result: { viewers: Viewer[] } = await response.json();
          if (!controller.signal.aborted) setCandidates(result.viewers);
        } catch {
          if (!controller.signal.aborted) setCandidateError("Could not find accounts.");
        } finally {
          if (!controller.signal.aborted) setLoadingCandidates(false);
        }
      })();
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [endpoint, departmentId, search, usesViewers]);

  const selection = new Set(viewers.map(viewer => viewer.userId));
  const changed = snapshot && (displayedVisibility !== snapshot.visibility || localOverride !== snapshot.localOverride
    || contactLeaderEnabled !== Boolean(snapshot.contactLeaderEnabled)
    || selection.size !== snapshot.viewers.length
    || snapshot.viewers.some(viewer => !selection.has(viewer.userId)));
  const options = candidates.filter(candidate => !selection.has(candidate.userId));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!snapshot || !changed || busy || conflict) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({
          visibility: displayedVisibility, viewerIds: [...selection],
          expectedVisibility: snapshot.visibility, expectedViewerIds: snapshot.viewers.map(viewer => viewer.userId),
          expectedLocalOverride: snapshot.localOverride,
          contactLeaderEnabled, expectedContactLeaderEnabled: snapshot.contactLeaderEnabled ?? false,
          ...(hasSource || localOverride ? { overrideSource: localOverride } : {}),
        }),
      });
      const result = await response.json() as Settings & { error?: string };
      if (!response.ok) {
        setConflict(response.status === 409);
        throw new Error(result.error ?? "Could not save group visibility.");
      }
      apply(result);
      setInfo("Group visibility saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save group visibility.");
    } finally {
      setBusy(false);
    }
  }

  const publicPath = "/group/" + groupId;
  return <form className="community-group-form" onSubmit={event => void save(event)}>
    {error && <p role="alert">{error}</p>}
    {info && <p role="status">{info}</p>}
    {(!snapshot || conflict) && !busy && <button type="button" onClick={() => setRevision(current => current + 1)}>Reload visibility settings</button>}
    {!snapshot && busy && <p role="status">Loading group visibility…</p>}
    {snapshot && <>
      {hasSource && <label>Manage visibility
        <select value={localOverride ? "local" : "source"} onChange={event => setLocalOverride(event.target.value === "local")} disabled={busy}>
          <option value="source">Follow ChurchTools visibility</option>
          <option value="local">Set visibility in Smart-Church</option>
        </select>
      </label>}
      <label>Who can view this group?
        <select value={displayedVisibility ?? ""} onChange={event => {
          setVisibility((event.target.value || null) as Visibility);
          setLocalOverride(true);
        }} disabled={busy || followingSource}>
          {modes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {displayedVisibility === "public" && <p>Anyone with the link can view the name and description while the group is active.</p>}
      <label><input type="checkbox" checked={contactLeaderEnabled} disabled={busy}
        onChange={event => setContactLeaderEnabled(event.target.checked)} /> Allow visitors to contact the group leaders</label>
      {contactLeaderEnabled && <p>The contact button appears on the public group page while the group is active and has a current leader with an email address.</p>}
      {displayedVisibility === "internal" && <p>Signed-in location members can view the group. Drafts are restricted.</p>}
      {displayedVisibility === "restricted" && <p>Active group members, Groups managers, and people granted access can view this group.</p>}
      {displayedVisibility === "hidden" && <p>Groups managers and people granted access can view this group.</p>}
      {usesViewers && <fieldset disabled={busy}>
        <legend>Viewer access</legend>
        {viewers.length > 0 && <ul>{viewers.map(viewer => <li key={viewer.userId}>
          {viewer.name} <button type="button" aria-label={"Remove " + viewer.name}
            onClick={() => setViewers(current => current.filter(item => item.userId !== viewer.userId))}>Remove</button>
        </li>)}</ul>}
        <label>Find a location account
          <input type="search" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} />
        </label>
        {loadingCandidates && <p role="status">Finding accounts…</p>}
        {candidateError && <p role="alert">{candidateError}</p>}
        {!loadingCandidates && !candidateError && options.length === 0 && <p>No matching accounts.</p>}
        {options.length > 0 && <label>Add a viewer
          <select value="" onChange={event => {
            const viewer = options.find(option => option.userId === event.target.value);
            if (viewer) setViewers(current => [...current, viewer]);
          }}>
            <option value="">Choose an account</option>
            {options.map(viewer => <option key={viewer.userId} value={viewer.userId}>{viewer.name}</option>)}
          </select>
        </label>}
      </fieldset>}
      <button type="submit" className="button button-primary" disabled={!changed || busy || conflict}>Save visibility</button>
      {status === "active" && snapshot.visibility === "public" && <div className="community-inline-actions">
        <a href={publicPath} target="_blank" rel="noreferrer">Open public group page</a>
        <button type="button" onClick={() => {
          if (!navigator.clipboard) {
            setInfo("Open the public group page to copy its address.");
            return;
          }
          void navigator.clipboard.writeText(new URL(publicPath, window.location.origin).href)
            .then(() => setInfo("Public group link copied."))
            .catch(() => setInfo("Open the public group page to copy its address."));
        }}>Copy public link</button>
      </div>}
    </>}
  </form>;
}
