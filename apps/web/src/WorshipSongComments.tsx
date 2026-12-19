import { useEffect, useState, type FormEvent } from "react";
import { formatUserDate } from "./date-format";
import { translate } from "./i18n";

type SongComment = {
  id: string;
  body: string;
  authorName: string;
  createdAt: string;
  canDelete: boolean;
};

type CommentPage = { comments: SongComment[]; nextCursor?: string };

export type WorshipCommentAccess = {
  departmentId: string;
  csrfToken: string;
  canManage: boolean;
};

export function WorshipSongComments({ songId, arrangementId, departmentId, csrfToken, canManage }: WorshipCommentAccess & {
  songId: string;
  arrangementId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<CommentPage>();
  const [loadRevision, setLoadRevision] = useState(0);
  const [draft, setDraft] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [changeFailed, setChangeFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const path = "/api/worship/songs/" + encodeURIComponent(songId) + "/comments";
  const query = arrangementId ? "?arrangementId=" + encodeURIComponent(arrangementId) : "";

  const firstPageLoaded = !!page;
  useEffect(() => {
    if (!open || firstPageLoaded) return;
    const controller = new AbortController();
    setLoadFailed(false);
    void fetch(path + query, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as CommentPage;
      if (!controller.signal.aborted) setPage(result);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, [departmentId, firstPageLoaded, loadRevision, open, path, query]);

  async function loadOlder() {
    if (!page?.nextCursor || loadingOlder || busy) return;
    setLoadingOlder(true);
    setLoadFailed(false);
    try {
      const cursor = (query ? "&" : "?") + "before=" + encodeURIComponent(page.nextCursor);
      const response = await fetch(path + query + cursor, {
        headers: { "x-department-id": departmentId }, cache: "no-store",
      });
      if (response.status === 404) {
        setPage(undefined);
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json() as CommentPage;
      const seen = new Set(page.comments.map(comment => comment.id));
      setPage({ comments: [...page.comments, ...result.comments.filter(comment => !seen.has(comment.id))], nextCursor: result.nextCursor });
    } catch {
      setLoadFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !canManage || !page || busy || loadingOlder) return;
    setBusy(true);
    setChangeFailed(false);
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ body, arrangementId }),
      });
      if (!response.ok) throw new Error();
      const comment = await response.json() as SongComment;
      setPage(current => current && { ...current, comments: [comment, ...current.comments.filter(item => item.id !== comment.id)] });
      setDraft("");
    } catch {
      setChangeFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function removeComment(id: string) {
    if (busy || loadingOlder) return;
    setBusy(true);
    setChangeFailed(false);
    try {
      const response = await fetch(path + "/" + encodeURIComponent(id), {
        method: "DELETE", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken },
      });
      if (!response.ok) throw new Error();
      setPage(current => current && { ...current, comments: current.comments.filter(comment => comment.id !== id) });
      setConfirmDelete(undefined);
    } catch {
      setChangeFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <details className="worship-song-comments" onToggle={event => {
    const expanded = event.currentTarget.open;
    if (expanded && !busy && !loadingOlder) setPage(undefined);
    setOpen(expanded);
  }}>
    <summary>{translate(arrangementId ? "events.worshipArrangementComments" : "events.worshipSongComments")}</summary>
    {open && <div className="worship-comments-content">
      {loadFailed && <p role="alert">{translate("events.worshipCommentsLoadFailed")} {!page && <button className="button button-quiet"
        type="button" onClick={() => setLoadRevision(revision => revision + 1)}>{translate("events.tryAgain")}</button>}</p>}
      {!page && !loadFailed && <p role="status">{translate("events.worshipCommentsLoading")}</p>}
      {changeFailed && <p role="alert">{translate("events.worshipCommentChangeFailed")}</p>}
      {page && <>
        <div aria-live="polite">
          {page.comments.length === 0 && <p>{translate("events.worshipNoComments")}</p>}
          {page.comments.length > 0 && <ul>{page.comments.map(comment => <li key={comment.id}>
            <div><strong>{comment.authorName}</strong> <time dateTime={comment.createdAt}>{formatUserDate(comment.createdAt, true)}</time></div>
            <p>{comment.body}</p>
            {comment.canDelete && (confirmDelete === comment.id ? <div className="worship-comment-actions">
              <button className="button button-danger" type="button" disabled={busy || loadingOlder} onClick={() => void removeComment(comment.id)}>{translate("events.worshipConfirmDeleteComment")}</button>
              <button className="button button-quiet" type="button" onClick={() => setConfirmDelete(undefined)}>{translate("events.cancel")}</button>
            </div> : <button className="button button-quiet" type="button" onClick={() => setConfirmDelete(comment.id)}>{translate("events.worshipDeleteComment")}</button>)}
          </li>)}</ul>}
        </div>
        {page.nextCursor && <button className="button button-secondary" type="button" disabled={loadingOlder || busy}
          onClick={() => void loadOlder()}>{translate("events.worshipOlderComments")}</button>}
        {canManage && <form onSubmit={event => void addComment(event)}>
          <label>{translate("events.worshipWriteComment")}<textarea rows={2} required maxLength={1000} value={draft}
            onChange={event => setDraft(event.currentTarget.value)} /></label>
          <button className="button button-secondary" type="submit" disabled={busy || loadingOlder || !draft.trim()}>{translate("events.worshipPostComment")}</button>
        </form>}
      </>}
    </div>}
  </details>;
}
