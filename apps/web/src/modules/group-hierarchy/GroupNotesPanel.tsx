import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { groupNoteLinkPath } from "../../group-note-link";
import { subscribeRealtime } from "../../realtime";
import "./group-notes.css";

type Audience = "group_leaders" | "group_members" | "group_managers";
type NoteDraft = { title: string; body: string; audience: Audience };
type GroupNote = NoteDraft & {
  id: string; createdAt: string; authorName: string; revision: string; canEdit: boolean; canArchive: boolean;
};
type NotesResponse = { notes: GroupNote[]; canManage: boolean; canManageAudience: boolean; canView?: boolean };
type NotesView = { notes: NotesResponse | null; target: GroupNote | null; targetId?: string; loadFailed: boolean };
type GroupNotesProps = {
  departmentId: string;
  groupId: string;
  csrfToken: string;
  language: string;
  targetNoteId?: string;
  onManageChange?: (canManage: boolean) => void;
  onChanged?: () => void;
};

const emptyDraft: NoteDraft = { title: "", body: "", audience: "group_leaders" };
const notesCopy = {
  en: { title: "Group notes", heading: "Title", body: "Note", audience: "Audience", group_leaders: "Group leaders and managers", group_members: "Active group members, leaders and managers", group_managers: "Group managers only", empty: "No group notes yet.", add: "Add note", edit: "Edit note", save: "Save note", cancel: "Cancel edit", archive: "Archive note", confirmArchive: "Archive this group note?", added: "Group note added.", saved: "Group note saved.", archived: "Group note archived.", copy: "Copy note link", copied: "Note link copied.", manualCopy: "Note link", unavailable: "This group note is unavailable.", loading: "Loading group note…", loadError: "Could not load group notes.", writeError: "Could not change this group note.", conflict: "This note changed. Reopen it to edit the latest version." },
  de: { title: "Gruppennotizen", heading: "Titel", body: "Notiz", audience: "Sichtbar für", group_leaders: "Gruppenleitende und Gruppenverwaltung", group_members: "Aktive Gruppenmitglieder, Gruppenleitende und Gruppenverwaltung", group_managers: "Nur Gruppenverwaltung", empty: "Noch keine Gruppennotizen.", add: "Notiz hinzufügen", edit: "Notiz bearbeiten", save: "Notiz speichern", cancel: "Bearbeitung abbrechen", archive: "Notiz archivieren", confirmArchive: "Diese Gruppennotiz archivieren?", added: "Gruppennotiz hinzugefügt.", saved: "Gruppennotiz gespeichert.", archived: "Gruppennotiz archiviert.", copy: "Notizlink kopieren", copied: "Notizlink kopiert.", manualCopy: "Notizlink", unavailable: "Diese Gruppennotiz ist nicht verfügbar.", loading: "Gruppennotiz wird geladen…", loadError: "Gruppennotizen konnten nicht geladen werden.", writeError: "Diese Gruppennotiz konnte nicht geändert werden.", conflict: "Diese Notiz wurde geändert. Öffne sie erneut, um die aktuelle Version zu bearbeiten." },
  fr: { title: "Notes du groupe", heading: "Titre", body: "Note", audience: "Visible par", group_leaders: "Responsables et gestionnaires du groupe", group_members: "Membres actifs, responsables et gestionnaires du groupe", group_managers: "Gestionnaires du groupe uniquement", empty: "Aucune note de groupe pour le moment.", add: "Ajouter une note", edit: "Modifier la note", save: "Enregistrer la note", cancel: "Annuler la modification", archive: "Archiver la note", confirmArchive: "Archiver cette note de groupe ?", added: "Note de groupe ajoutée.", saved: "Note de groupe enregistrée.", archived: "Note de groupe archivée.", copy: "Copier le lien de la note", copied: "Lien de la note copié.", manualCopy: "Lien de la note", unavailable: "Cette note de groupe est indisponible.", loading: "Chargement de la note du groupe…", loadError: "Impossible de charger les notes du groupe.", writeError: "Impossible de modifier cette note de groupe.", conflict: "Cette note a été modifiée. Rouvrez-la pour modifier la dernière version." },
  it: { title: "Note del gruppo", heading: "Titolo", body: "Nota", audience: "Visibile a", group_leaders: "Responsabili e gestori del gruppo", group_members: "Membri attivi, responsabili e gestori del gruppo", group_managers: "Solo gestori del gruppo", empty: "Nessuna nota del gruppo.", add: "Aggiungi nota", edit: "Modifica nota", save: "Salva nota", cancel: "Annulla modifica", archive: "Archivia nota", confirmArchive: "Archiviare questa nota del gruppo?", added: "Nota del gruppo aggiunta.", saved: "Nota del gruppo salvata.", archived: "Nota del gruppo archiviata.", copy: "Copia link della nota", copied: "Link della nota copiato.", manualCopy: "Link della nota", unavailable: "Questa nota del gruppo non è disponibile.", loading: "Caricamento della nota del gruppo…", loadError: "Impossibile caricare le note del gruppo.", writeError: "Impossibile modificare questa nota del gruppo.", conflict: "Questa nota è stata modificata. Riaprila per modificare la versione più recente." },
};

function copyFor(language: string) {
  const locale = language.split("-")[0];
  return locale === "de" || locale === "fr" || locale === "it" ? notesCopy[locale] : notesCopy.en;
}

export function groupNoteUnavailableMessage(language: string) {
  return copyFor(language).unavailable;
}

export function GroupNotesPanel(props: GroupNotesProps) {
  return <ScopedGroupNotesPanel key={`${props.departmentId}:${props.groupId}:${props.targetNoteId ?? ""}`} {...props} />;
}

function ScopedGroupNotesPanel({ departmentId, groupId, csrfToken, language, targetNoteId, onManageChange, onChanged }: GroupNotesProps) {
  const text = copyFor(language);
  const headingId = useId();
  const groupNotesPath = `/api/modules/group-hierarchy/groups/${encodeURIComponent(groupId)}/notes`;
  const [view, setView] = useState<NotesView | null>(null);
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState(emptyDraft);
  const [editing, setEditing] = useState<GroupNote | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [manualLink, setManualLink] = useState("");
  const mutation = useRef<AbortController | null>(null);
  const copyVersion = useRef(0);
  const targetHeading = useRef<HTMLHeadingElement>(null);
  const focusedTarget = useRef(false);
  const visibleNotes = view?.notes;
  const canManage = Boolean(visibleNotes?.canManage);
  const canView = visibleNotes?.canView ?? Boolean(canManage || visibleNotes?.notes.length);
  const target = view?.targetId === targetNoteId ? view?.target : null;

  useEffect(() => {
    const controller = new AbortController();
    const get = async <T,>(path: string) => {
      const response = await fetch(path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<T>;
    };
    void Promise.allSettled([
      get<NotesResponse>(groupNotesPath),
      targetNoteId ? get<GroupNote>(`${groupNotesPath}/${encodeURIComponent(targetNoteId)}`) : null,
    ]).then(([list, exact]) => {
      if (controller.signal.aborted) return;
      const notes = list.status === "fulfilled" ? list.value : null;
      const authorized = notes?.canView ?? Boolean(notes?.canManage || notes?.notes.length);
      const candidate = exact.status === "fulfilled" && exact.value?.id === targetNoteId ? exact.value : null;
      const found = authorized && candidate && (candidate.audience === "group_members" || (
        notes?.canManage && (candidate.audience === "group_leaders" || (candidate.audience === "group_managers" && notes.canManageAudience))
      )) ? candidate : null;
      setView({ notes, target: found, targetId: targetNoteId, loadFailed: list.status === "rejected" });
    });
    return () => controller.abort();
  }, [departmentId, groupNotesPath, targetNoteId, revision]);

  useEffect(() => {
    const refresh = (invalidate: boolean) => {
      copyVersion.current += 1;
      if (invalidate) {
        if (document.activeElement === targetHeading.current) focusedTarget.current = false;
        setView(null);
      }
      setManualLink("");
      setRevision(value => value + 1);
    };
    const subscriptions = ["module:group-hierarchy:notes-changed", "core:groups:changed", "core:contacts:changed"].map(topic =>
      subscribeRealtime(topic, event => { if (event.departmentId === departmentId) refresh(true); }));
    const refreshOnFocus = () => refresh(false);
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      subscriptions.forEach(unsubscribe => unsubscribe());
      window.removeEventListener("focus", refreshOnFocus);
      mutation.current?.abort();
      copyVersion.current += 1;
    };
  }, [departmentId]);

  useEffect(() => { onManageChange?.(canManage); }, [canManage, onManageChange]);

  useEffect(() => {
    if (!view || !editing) return;
    const current = editing.id === targetNoteId ? target : visibleNotes?.notes.find(note => note.id === editing.id);
    if (canManage && current?.canEdit) return;
    setEditing(null);
    setDraft(emptyDraft);
  }, [view, visibleNotes, canManage, editing, target, targetNoteId]);

  useEffect(() => {
    if (!target || focusedTarget.current || !targetHeading.current) return;
    focusedTarget.current = true;
    targetHeading.current.focus();
  }, [target]);

  function resetDraft() {
    setDraft(emptyDraft);
    setEditing(null);
  }

  async function changeNote(method: "POST" | "PUT" | "DELETE", note?: GroupNote) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setSaving(true);
    setError("");
    setNotice("");
    copyVersion.current += 1;
    setManualLink("");
    try {
      const response = await fetch(note ? `${groupNotesPath}/${encodeURIComponent(note.id)}` : groupNotesPath, {
        method, signal: controller.signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(method === "DELETE" ? {} : note ? { ...draft, revision: note.revision } : draft),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(response.status === 409 ? text.conflict : text.writeError);
        if (response.status === 409 || response.status === 403 || response.status === 404) {
          setView(null);
          setRevision(value => value + 1);
        }
        return;
      }
      if (method !== "DELETE") resetDraft();
      setNotice(method === "POST" ? text.added : method === "PUT" ? text.saved : text.archived);
      setView(null);
      setRevision(value => value + 1);
      onChanged?.();
    } catch {
      if (!controller.signal.aborted) setError(text.writeError);
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !draft.title.trim() || !draft.body.trim()) return;
    void changeNote(editing ? "PUT" : "POST", editing ?? undefined);
  }

  async function copyLink(note: GroupNote) {
    const path = groupNoteLinkPath(departmentId, groupId, note.id);
    if (!path) return;
    const url = new URL(path, window.location.origin).href;
    const version = ++copyVersion.current;
    setManualLink("");
    try {
      await navigator.clipboard.writeText(url);
      if (copyVersion.current === version) setNotice(text.copied);
    } catch {
      if (copyVersion.current === version) setManualLink(url);
    }
  }

  if (!targetNoteId && !canView && !view?.loadFailed) return null;
  const notes = canView ? (visibleNotes?.notes ?? []).filter(note => note.id !== targetNoteId) : [];
  const rows = target ? [target, ...notes] : notes;
  return <section className="group-notes-panel" aria-labelledby={headingId}>
    <h3 id={headingId}>{text.title}</h3>
    {targetNoteId && !target && <p role="status">{view ? text.unavailable : text.loading}</p>}
    {view?.loadFailed && !targetNoteId && <p role="alert">{text.loadError}</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {manualLink && <label>{text.manualCopy}<input readOnly value={manualLink} onFocus={event => event.target.select()} /></label>}
    {canManage && <form className="group-notes-form" onSubmit={submit}>
      <label>{text.heading}<input required maxLength={160} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
      <label>{text.body}<textarea required maxLength={10000} rows={4} value={draft.body} onChange={event => setDraft({ ...draft, body: event.target.value })} /></label>
      <label>{text.audience}<select value={draft.audience} disabled={saving} onChange={event => setDraft({ ...draft, audience: event.target.value as Audience })}>
        <option value="group_leaders">{text.group_leaders}</option>
        <option value="group_members">{text.group_members}</option>
        {visibleNotes?.canManageAudience && <option value="group_managers">{text.group_managers}</option>}
      </select></label>
      <div className="group-notes-actions">
        <button className="button button-primary" type="submit" disabled={saving || !draft.title.trim() || !draft.body.trim()}>{editing ? text.save : text.add}</button>
        {editing && <button className="button button-secondary" type="button" disabled={saving} onClick={resetDraft}>{text.cancel}</button>}
      </div>
    </form>}
    {rows.length ? rows.map(note => <article className="group-note" key={note.id}>
      <h4 ref={note.id === target?.id ? targetHeading : undefined} tabIndex={note.id === target?.id ? -1 : undefined} data-no-translate>{note.title}</h4>
      <small><span data-no-translate>{note.authorName}</span> · <time dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleString(language)}</time> · {text[note.audience]}</small>
      <p className="group-note-body" data-no-translate>{note.body}</p>
      <div className="group-notes-actions">
        <button className="button button-secondary" type="button" onClick={() => void copyLink(note)}>{text.copy}</button>
        {note.canEdit && <button className="button button-secondary" type="button" disabled={saving} onClick={() => {
          setEditing(note); setDraft({ title: note.title, body: note.body, audience: note.audience }); setError("");
        }}>{text.edit}</button>}
        {note.canArchive && <button className="button button-secondary" type="button" disabled={saving || editing?.id === note.id} onClick={() => {
          if (window.confirm(text.confirmArchive)) void changeNote("DELETE", note);
        }}>{text.archive}</button>}
      </div>
    </article>) : canView && !targetNoteId && <p>{text.empty}</p>}
  </section>;
}
