import { useEffect, useState, type FormEvent } from "react";

type NoteVisibility = "people_managers" | "private_people";
const visibilityLabels: Record<NoteVisibility, string> = {
  people_managers: "People managers only",
  private_people: "Private People readers",
};

type Note = {
  id: string;
  body: string;
  visibility?: NoteVisibility;
  revision: number;
  createdAt: string;
  createdBy: string | null;
  editedAt: string | null;
  editedBy: string | null;
  archivedAt: string | null;
  archivedBy: string | null;
};
type NotesPage = { notes: Note[]; hasMore: boolean; canManage: boolean };

export function PersonPrivateNotes({ contactId, archived, manager, request }: {
  contactId: string;
  archived: boolean;
  manager: boolean;
  request: <T>(url: string, init?: RequestInit) => Promise<T>;
}) {
  const path = "/api/people-records/" + contactId + "/private-notes";
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<NotesPage | null>(null);
  const [loadError, setLoadError] = useState("");
  const [writeError, setWriteError] = useState("");
  const [edit, setEdit] = useState<Note | null>(null);
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<NoteVisibility>("people_managers");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const canManage = manager && (data?.canManage ?? true);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setLoadError("");
    request<NotesPage>(path + "?archived=" + showArchived + "&offset=" + page * 20, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message); });
    return () => controller.abort();
  }, [path, request, page, refresh, showArchived]);

  function clearEditor() {
    setEdit(null);
    setBody("");
    setVisibility("people_managers");
  }

  async function mutate(url: string, method: "POST" | "PUT", value: object, options?: { restartPage?: boolean; notice?: string }) {
    if (!canManage || saving || archived) return;
    setSaving(true);
    setWriteError("");
    setNotice("");
    try {
      await request(url, { method, body: JSON.stringify(value) });
      clearEditor();
      if (options?.restartPage) setPage(0);
      setNotice(options?.notice ?? "");
      setRefresh(current => current + 1);
    } catch (error) {
      setWriteError(error instanceof Error ? error.message : "Could not save changes to the note.");
      setRefresh(current => current + 1);
    } finally {
      setSaving(false);
    }
  }

  function setNoteArchived(note: Note, archive: boolean) {
    return mutate(path + "/" + note.id + (archive ? "/archive" : "/restore"), "POST", { revision: note.revision },
      { notice: archive ? "Note archived." : "Note restored to active notes." });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || saving || archived || showArchived || !body.trim()) return;
    if (edit) void mutate(path + "/" + edit.id, "PUT", { body, visibility, revision: edit.revision });
    else void mutate(path, "POST", { body, visibility }, { restartPage: true });
  }

  return <section aria-label="Private profile notes">
    <h3>Private profile notes</h3>
    <p>{canManage ? "Each note has a reading audience. Only People managers at this location can add or change notes." : "You can read notes shared with private People readers. Only People managers can add or change notes."}</p>
    <div className="module-toolbar">
      <button type="button" disabled={saving} onClick={() => {
        setShowArchived(!showArchived);
        setPage(0);
        clearEditor();
        setWriteError("");
        setNotice("");
      }}>{showArchived ? "Show active notes" : "Show archived notes"}</button>
    </div>
    {loadError && <p role="alert">{loadError} <button type="button" onClick={() => setRefresh(current => current + 1)}>Retry</button></p>}
    {writeError && <p role="alert">{writeError}</p>}
    {notice && <p role="status">{notice}</p>}
    {!data && !loadError && <p>Loading notes…</p>}
    {data?.notes.length === 0 && <p>No {showArchived ? "archived" : "active"} notes on this page.</p>}
    {data?.notes.map(note => <article className="people-record-detail" key={note.id}>
      <strong>{visibilityLabels[note.visibility ?? "people_managers"]}</strong>
      <p data-no-translate style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{note.body}</p>
      <small>Added by {note.createdBy ?? "Unknown"} on {new Date(note.createdAt).toLocaleString()}</small>
      {note.editedAt && <small>Edited by {note.editedBy ?? "Unknown"} on {new Date(note.editedAt).toLocaleString()}</small>}
      {note.archivedAt && <small>Archived by {note.archivedBy ?? "Unknown"} on {new Date(note.archivedAt).toLocaleString()}</small>}
      {canManage && !archived && <div className="module-toolbar">
        {note.archivedAt
          ? <button type="button" disabled={saving} onClick={() => void setNoteArchived(note, false)}>Restore note</button>
          : <>
            <button type="button" disabled={saving} onClick={() => { setEdit(note); setBody(note.body); setVisibility(note.visibility ?? "people_managers"); setWriteError(""); setNotice(""); }}>Edit note</button>
            <button type="button" disabled={saving || Boolean(edit)} onClick={() => void setNoteArchived(note, true)}>Archive note</button>
          </>}
      </div>}
    </article>)}
    {(page > 0 || data?.hasMore) && <nav aria-label="Private notes pages" className="module-toolbar">
      <button type="button" disabled={page === 0 || saving} onClick={() => setPage(page - 1)}>Previous notes</button>
      <span>Page {page + 1}</span>
      <button type="button" disabled={!data?.hasMore || saving} onClick={() => setPage(page + 1)}>Next notes</button>
    </nav>}
    {canManage && !archived && !showArchived && <form onSubmit={submit}>
      <label>Note audience<select value={visibility} disabled={saving} onChange={event => setVisibility(event.target.value as NoteVisibility)}>
        <option value="people_managers">People managers only</option>
        <option value="private_people">Private People readers</option>
      </select></label>
      <p>{visibility === "people_managers" ? "Only People managers can read this note." : "People with private People access at this location can read this note."}</p>
      <label>{edit ? "Edit note text" : "New private note"}<textarea required maxLength={4000} value={body} disabled={saving} onChange={event => setBody(event.target.value)}/></label>
      <button disabled={saving || !body.trim()}>{edit ? "Save note changes" : "Add private note"}</button>
      {edit && <button type="button" disabled={saving} onClick={clearEditor}>Cancel edit</button>}
    </form>}
  </section>;
}
