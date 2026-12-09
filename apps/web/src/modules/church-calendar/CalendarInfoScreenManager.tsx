import { useEffect, useRef, useState, type FormEvent } from "react";
import { ExternalLink, Link2, Plus, X } from "lucide-react";
import { calendarInfoScreenPath } from "./calendar-info-screen-link";
import "./calendar-info-screens.css";

type Choice = { id: string; name: string };
type Screen = {
  id: string; name: string; calendarIds: string[]; resourceIds: string[]; days: number;
  includeInternal: boolean; showSubtitle: boolean; showDescription: boolean; showStaffing: boolean; zoom: number;
};
type Draft = Omit<Screen, "id" | "days" | "zoom"> & { id?: string; days: string; zoom: string };
const endpoint = "/api/modules/church-calendar/info-screens";
const selectionLimit = 24;

function SelectionList({ title, choices, ids, onChange, disabled }: {
  title: string; choices: readonly Choice[]; ids: string[]; onChange: (ids: string[]) => void; disabled: boolean;
}) {
  if (!choices.length) return null;
  return <fieldset className="calendar-info-screen-choices">
    <legend>{title}</legend>
    {choices.map((choice) => {
      const checked = ids.includes(choice.id);
      return <label key={choice.id} className="church-calendar-check">
        <input type="checkbox" checked={checked} disabled={disabled || (!checked && ids.length >= selectionLimit)}
          onChange={(event) => onChange(event.target.checked ? [...ids, choice.id] : ids.filter(id => id !== choice.id))} />
        <span>{choice.name}</span>
      </label>;
    })}
    {ids.length >= selectionLimit && <small>24 selections reached.</small>}
  </fieldset>;
}

export function CalendarInfoScreenManager({ departmentId, csrfToken, calendars, selectedCalendarIds, onClose }: {
  departmentId: string; csrfToken: string; calendars: readonly Choice[]; selectedCalendarIds: readonly string[]; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lifetime = useRef<AbortController>(undefined);
  const [rows, setRows] = useState<{ screens: Screen[]; resources: Choice[] }>();
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [linkToCopy, setLinkToCopy] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    void fetch(endpoint, { headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load Info Screens.");
        const result: { screens: Screen[]; resources: Choice[] } = await response.json();
        if (!controller.signal.aborted) setRows(result);
      }).catch(() => {
        if (!controller.signal.aborted) setLoadError("Could not load Info Screens.");
      });
    return () => controller.abort();
  }, [departmentId, revision]);

  function startDraft(screen?: Screen) {
    setError("");
    setNotice("");
    setLinkToCopy("");
    setDraft(screen ? {
      ...screen, days: String(screen.days), zoom: String(screen.zoom),
      calendarIds: screen.calendarIds.filter(id => calendars.some(calendar => calendar.id === id)),
      resourceIds: screen.resourceIds.filter(id => rows?.resources.some(resource => resource.id === id)),
    } : {
      name: "", calendarIds: selectedCalendarIds.filter(id => calendars.some(calendar => calendar.id === id)).slice(0, selectionLimit),
      resourceIds: [], days: "7", includeInternal: false, showSubtitle: true, showDescription: false, showStaffing: false, zoom: "100",
    });
  }

  const days = Number(draft?.days);
  const zoom = Number(draft?.zoom);
  const valid = Boolean(draft?.name.trim() && draft.calendarIds.length > 0 && draft.calendarIds.length <= selectionLimit
    && Number.isInteger(days) && days >= 1 && days <= 14 && Number.isInteger(zoom) && zoom >= 50 && zoom <= 200);

  async function write(method: "POST" | "PUT" | "DELETE", id?: string, body?: Omit<Screen, "id">) {
    if (busy) return;
    const signal = lifetime.current?.signal;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(id ? `${endpoint}/${id}` : endpoint, {
        method, signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(detail.error ?? "Could not update the Info Screen.");
      }
      const saved: Screen | undefined = method === "DELETE" ? undefined : await response.json();
      if (signal?.aborted) return;
      setRows(current => current && {
        ...current, screens: [...current.screens.filter(screen => screen.id !== (saved?.id ?? id)), ...(saved ? [saved] : [])],
      });
      setDraft(undefined);
      setLinkToCopy("");
      setNotice(method === "DELETE" ? "Info Screen deleted." : "Info Screen saved.");
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not update the Info Screen.");
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !valid) return;
    const { id, ...rest } = draft;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const updating = id && submitter?.getAttribute("value") !== "copy";
    void write(updating ? "PUT" : "POST", updating ? id : undefined, { ...rest, name: rest.name.trim(), days, zoom });
  }

  async function copy(path: string) {
    const link = new URL(path, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(link);
      setLinkToCopy("");
      setNotice("Info Screen link copied.");
    } catch { setLinkToCopy(link); }
  }

  return <dialog className="church-calendar-modal calendar-info-screen-manager" ref={dialog} aria-labelledby="calendar-info-screen-manager-title" onClose={onClose}>
    <header><div><h2 id="calendar-info-screen-manager-title">Info Screens</h2>
      <p>Choose which appointments to display. Viewers sign in and see appointments their Calendar access allows.</p>
    </div><button type="button" className="icon-button" aria-label="Close Info Screens" onClick={onClose}><X size={18} /></button></header>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {loadError && <p role="alert">{loadError} <button type="button" className="button button-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></p>}
    {!rows && !loadError && <p role="status">Loading Info Screens…</p>}
    {rows && !draft && <>
      <button type="button" className="button button-primary" onClick={() => startDraft()} disabled={busy || !calendars.length}><Plus size={16} /> New Info Screen</button>
      {!rows.screens.length && <p>No saved Info Screens.</p>}
      <ul className="calendar-info-screen-list">{[...rows.screens].sort((left, right) => left.name.localeCompare(right.name)).map(screen => {
        const path = calendarInfoScreenPath(departmentId, screen.id);
        return <li key={screen.id}><strong>{screen.name}</strong>
          <div className="calendar-info-screen-row-actions">
            {path && <><a className="button button-secondary" href={path} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open screen</a>
              <button type="button" className="button button-secondary" onClick={() => void copy(path)}><Link2 size={15} /> Copy link</button></>}
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => startDraft(screen)}>Edit</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => {
              if (window.confirm(`Delete Info Screen “${screen.name}”?`)) void write("DELETE", screen.id);
            }}>Delete</button>
          </div>
        </li>;
      })}</ul>
      {linkToCopy && <label>Info Screen link<input type="url" value={linkToCopy} readOnly onFocus={event => event.currentTarget.select()} /></label>}
    </>}
    {rows && draft && <form onSubmit={save}>
      <div className="church-calendar-form-grid">
        <label className="wide">Screen name<input required maxLength={120} value={draft.name} disabled={busy} onChange={event => setDraft({ ...draft, name: event.currentTarget.value })} /></label>
        <label>Days to display<input type="number" min={1} max={14} required value={draft.days} disabled={busy} onChange={event => setDraft({ ...draft, days: event.currentTarget.value })} /></label>
        <label>Zoom (%)<input type="number" min={50} max={200} required value={draft.zoom} disabled={busy} onChange={event => setDraft({ ...draft, zoom: event.currentTarget.value })} /></label>
        <SelectionList title="Calendars (choose at least one)" choices={calendars} ids={draft.calendarIds}
          onChange={calendarIds => setDraft({ ...draft, calendarIds })} disabled={busy} />
        <SelectionList title="Show approved resource bookings" choices={rows.resources} ids={draft.resourceIds}
          onChange={resourceIds => setDraft({ ...draft, resourceIds })} disabled={busy} />
        <label className="church-calendar-check"><input type="checkbox" checked={draft.includeInternal} disabled={busy} onChange={event => setDraft({ ...draft, includeInternal: event.currentTarget.checked })} /> Include internal appointments</label>
        <label className="church-calendar-check"><input type="checkbox" checked={draft.showSubtitle} disabled={busy} onChange={event => setDraft({ ...draft, showSubtitle: event.currentTarget.checked })} /> Show subtitles</label>
        <label className="church-calendar-check"><input type="checkbox" checked={draft.showDescription} disabled={busy} onChange={event => setDraft({ ...draft, showDescription: event.currentTarget.checked })} /> Show descriptions</label>
        <label className="church-calendar-check"><input type="checkbox" checked={draft.showStaffing} disabled={busy} onChange={event => setDraft({ ...draft, showStaffing: event.currentTarget.checked })} /> Show staffing</label>
      </div>
      <footer><button type="button" className="button button-secondary" disabled={busy} onClick={() => { setDraft(undefined); setError(""); }}>Cancel</button>
        <button type="submit" className="button button-primary" disabled={busy || !valid}>{busy ? "Saving…" : draft.id ? "Save changes" : "Save Info Screen"}</button>
        {draft.id && <button type="submit" value="copy" className="button button-secondary" disabled={busy || !valid}>Save as new screen</button>}
      </footer>
    </form>}
  </dialog>;
}
