import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ServicePlanItem } from "@smart-church/contracts";

type ItemNote = { itemId: string; category: string; note: string };
type NotesPayload = { categories: string[]; notes: ItemNote[]; importedNotes?: ItemNote[]; canManage: boolean; error?: string };

function noteKey(itemId: string, category: string) {
  return `${itemId}:${category}`;
}

export function EventAgendaGroupNotes({ eventId, departmentId, csrfToken, timePlan }: {
  eventId: string; departmentId: string; csrfToken: string; timePlan: ServicePlanItem[];
}) {
  const [payload, setPayload] = useState<NotesPayload>();
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newItemId, setNewItemId] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const path = `/api/events/${eventId}/agenda-group-notes`;

  async function load(signal?: AbortSignal): Promise<NotesPayload> {
    const response = await fetch(path, { headers: { "x-department-id": departmentId }, signal });
    const data = await response.json() as NotesPayload;
    if (!response.ok || !Array.isArray(data.categories) || !Array.isArray(data.notes)) {
      throw new Error(data.error ?? "Could not load service-group notes.");
    }
    if (!signal?.aborted) {
      setPayload(data);
      setNewItemId((current) => current || timePlan.find((item) => item.agendaItemId)?.agendaItemId || "");
      setNewCategory((current) => current || data.categories[0] || "");
      setDrafts({});
    }
      return data;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setPayload(undefined);
    setError("");
    void load(controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load service-group notes.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, eventId]);

  const planItems = useMemo(() => timePlan.flatMap((item) => item.agendaItemId ? [{ id: item.agendaItemId, title: item.title }] : []), [timePlan]);
  const itemsById = useMemo(() => new Map(planItems.map((item) => [item.id, item])), [planItems]);
  const notes = (payload?.notes ?? []).filter((note) => itemsById.has(note.itemId));
  const importedNotes = (payload?.importedNotes ?? []).filter((note) => itemsById.has(note.itemId));
  const existingKeys = new Set(notes.map((note) => noteKey(note.itemId, note.category)));

  async function save(itemId: string, category: string, note: string) {
    const key = noteKey(itemId, category);
    setSavingKey(key);
    setError("");
    try {
      const response = await fetch(`${path}/${encodeURIComponent(itemId)}`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ category, note }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save service-group notes.");
      const refreshed = await load();
      setNewItemId(itemId);
      setNewCategory(refreshed.categories.find((nextCategory) => !refreshed.notes.some((entry) => entry.itemId === itemId && entry.category === nextCategory)) ?? category);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save service-group notes.");
    } finally {
      setSavingKey("");
    }
  }

  function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newItemId || !newCategory || !payload?.canManage) return;
    void save(newItemId, newCategory, drafts[noteKey(newItemId, newCategory)] ?? "");
  }

  if (payload && !payload.canManage && payload.categories.length === 0 && notes.length === 0 && importedNotes.length === 0) return null;

  return <section className="event-details-section event-agenda-group-notes">
    <h3>Service-group notes</h3>
    {loading && <p role="status">Loading service-group notes…</p>}
    {error && <p role="alert">{error}</p>}
    {payload && <>
      {notes.length ? <div className="event-agenda-group-note-list">{notes.map((note) => {
        const key = noteKey(note.itemId, note.category);
        const item = itemsById.get(note.itemId)!;
        return <article className="event-agenda-group-note" key={key}>
          <div><strong>{item.title}</strong><small>{note.category}</small></div>
          {payload.canManage ? <>
            <textarea rows={3} maxLength={4000} value={drafts[key] ?? note.note} onChange={(change) => setDrafts((current) => ({ ...current, [key]: change.target.value }))} aria-label={`Service-group note for ${item.title} · ${note.category}`} />
            <button className="button button-secondary" type="button" disabled={savingKey !== ""} onClick={() => void save(note.itemId, note.category, drafts[key] ?? note.note)}>{savingKey === key ? "Saving…" : "Save note"}</button><button className="button button-secondary" type="button" disabled={savingKey !== ""} onClick={() => void save(note.itemId, note.category, "")}>Remove note</button>
          </> : <p>{note.note}</p>}
        </article>;
      })}</div> : <p>No service-group notes are available for this run sheet.</p>}
      {importedNotes.length > 0 && <div className="event-agenda-group-notes-imported" aria-label="Imported ChurchTools notes">
        <strong>Imported ChurchTools notes · Read only</strong>
        <div className="event-agenda-group-note-list">{importedNotes.map((note, index) => {
          const item = itemsById.get(note.itemId)!;
          return <article className="event-agenda-group-note event-agenda-group-note-imported" key={`${note.itemId}:${note.category}:${index}`}>
            <div><strong>{item.title}</strong><small>{note.category} · Imported from ChurchTools</small></div>
            <p>{note.note}</p>
          </article>;
        })}</div>
      </div>}
      {payload.canManage && <form className="event-agenda-group-note-add" onSubmit={addNote}>
        <strong>Add a service-group note</strong>
        <div className="form-row">
          <label>Run-sheet item<select value={newItemId} onChange={(change) => { const itemId = change.target.value; setNewItemId(itemId); setNewCategory(payload.categories.find((category) => !existingKeys.has(noteKey(itemId, category))) ?? ""); }} required>
            {planItems.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></label>
          <label>Service group<select value={newCategory} onChange={(change) => setNewCategory(change.target.value)} required>
            {payload.categories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select></label>
        </div>
        <label>Note<textarea rows={3} maxLength={4000} value={drafts[noteKey(newItemId, newCategory)] ?? ""} onChange={(change) => setDrafts((current) => ({ ...current, [noteKey(newItemId, newCategory)]: change.target.value }))} /></label>
        <button className="button button-secondary" type="submit" disabled={savingKey !== "" || !newItemId || !newCategory || !(drafts[noteKey(newItemId, newCategory)] ?? "").trim() || existingKeys.has(noteKey(newItemId, newCategory))}>{savingKey === noteKey(newItemId, newCategory) ? "Saving…" : "Save note"}</button>
        {!planItems.length && <p>No run-sheet items are available.</p>}
        {planItems.length > 0 && !payload.categories.length && <p>No service-group categories are available for this gathering.</p>}
      </form>}
    </>}
  </section>;
}
