import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { WorshipSong } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";

type ReviewSong = { id: string; title: string; authors?: string; ccliNumber?: string };
type Review = {
  version: string;
  eligible: boolean;
  canEdit: boolean;
  plannedSongIds: string[];
  songIds: string[];
  reviewedAt: string | null;
  songs: ReviewSong[];
  restrictedSongs?: boolean;
};

const comparisonLabels = {
  en: ["Planned", "Selected", "Added", "Omitted", "Undo unsaved changes", "Select planned songs"],
  de: ["Geplant", "Ausgewählt", "Hinzugefügt", "Ausgelassen", "Ungespeicherte Änderungen verwerfen", "Geplante Lieder auswählen"],
  fr: ["Prévus", "Sélectionnés", "Ajoutés", "Omis", "Annuler les modifications non enregistrées", "Sélectionner les chants prévus"],
  it: ["Previsti", "Selezionati", "Aggiunti", "Omessi", "Annulla modifiche non salvate", "Seleziona i canti previsti"],
};

const maxSongs = 100;
const maxSearchResults = 50;

export function EventSongUsageReview({ eventId, departmentId, csrfToken, songs, onSaved }: {
  onSaved?: () => void;
  eventId: string; departmentId: string; csrfToken: string; songs: readonly WorshipSong[];
}) {
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState<Review>();
  const [draft, setDraft] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const path = "/api/events/" + encodeURIComponent(eventId) + "/song-usage-review";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReview(undefined);
    setDraft([]);
    setQuery("");
    setConflict(false);
    setBusy(false);
    setError("");
    setNotice("");
    void fetch(path, { headers: { "x-department-id": departmentId }, signal: controller.signal }).then(async response => {
      const result = await response.json() as Review & { error?: string };
      if (!response.ok || typeof result.version !== "string") throw new Error(result.error ?? translate("events.songUsageReviewLoadFailed"));
      if (!controller.signal.aborted) {
        setReview(result);
        setDraft(result.songIds);
      }
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : translate("events.songUsageReviewLoadFailed"));
    });
    return () => {
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [departmentId, open, path, reload]);

  async function save(songIds: string[] | null) {
    if (!review?.canEdit || !csrfToken || pending.current || conflict) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "PUT", signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ expectedVersion: review.version, songIds }),
      });
      const result = await response.json() as Review & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok || typeof result.version !== "string") {
        if (response.status === 409) setConflict(true);
        throw new Error(result.error ?? translate("events.songUsageReviewSaveFailed"));
      }
      setReview(result);
      onSaved?.();
      setDraft(result.songIds);
      setQuery("");
      setNotice(translate(songIds === null ? "events.songUsageReviewCleared" : "events.songUsageReviewSaved"));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : translate("events.songUsageReviewSaveFailed"));
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function toggle(id: string, checked: boolean) {
    setDraft(current => {
      if (!checked) return current.filter(songId => songId !== id);
      return current.includes(id) || current.length >= maxSongs ? current : [...current, id];
    });
    setNotice("");
  }

  const catalog = new Map<string, ReviewSong>(songs.map(song => [song.id, song]));
  for (const song of review?.songs ?? []) catalog.set(song.id, song);
  const selected = new Set(draft);
  const planned = new Set(review?.plannedSongIds);
  const added = draft.filter(id => !planned.has(id));
  const omitted = [...planned].filter(id => !selected.has(id));
  const [plannedLabel, selectedLabel, addedLabel, omittedLabel, undo, selectPlan] = comparisonLabels[getActiveLanguage()];
  const visible = [...new Set([...(review?.plannedSongIds ?? []), ...(review?.songIds ?? []), ...draft])]
    .flatMap(id => {
      const song = catalog.get(id);
      return song ? [song] : [];
    });
  const shownIds = new Set(visible.map(song => song.id));
  const needle = query.trim().toLocaleLowerCase();
  const additions = songs.filter(song => song.active && !shownIds.has(song.id)
    && [song.title, song.authors, song.ccliNumber].some(value => value?.toLocaleLowerCase().includes(needle)))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const canEdit = Boolean(review?.canEdit && csrfToken);
  const dirty = review && (review.songIds.length !== selected.size || review.songIds.some(id => !selected.has(id)));
  const changed = !review?.reviewedAt || dirty;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changed) void save(draft);
  }

  return <details className="event-details-section event-song-usage-review" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{translate("events.songUsageReview")}</summary>
    {open && <>
      {!review && !error && <p role="status">{translate("events.songUsageReviewLoading")}</p>}
      {error && <p role="alert">{error}</p>}
      {(conflict || error && !review) && <button className="button button-secondary" type="button"
        onClick={() => setReload(value => value + 1)}>{translate("events.songUsageReviewReload")}</button>}
      {notice && <p role="status">{notice}</p>}
      {review && !review.eligible && <p>{translate("events.songUsageReviewAfterService")}</p>}
      {review?.eligible && <>
        <p>{translate("events.songUsageReviewHelp")}</p>
        <p>{review.reviewedAt ? translate("events.songUsageReviewDate").replace("{date}", formatUserDate(review.reviewedAt, true))
          : translate("events.songUsageReviewNotReviewed")}</p>
        {review.restrictedSongs && <p role="status">{translate("events.songUsageReviewRestricted")}</p>}
        <form onSubmit={submit} aria-labelledby={headingId}>
          <h3 id={headingId}>{translate("events.songUsageReviewSongs")}</h3>
          <p role="status">{plannedLabel} ({planned.size}) · {selectedLabel} ({selected.size}) · {addedLabel} ({added.length}) · {omittedLabel} ({omitted.length})</p>
          <fieldset disabled={!canEdit || busy || conflict}>
            {canEdit && <div className="form-actions">
              <button className="button button-quiet" type="button" disabled={planned.size > maxSongs || (!added.length && !omitted.length)}
                onClick={() => { setDraft(review.plannedSongIds); setNotice(""); }}>{selectPlan}</button>
              <button className="button button-quiet" type="button" disabled={!dirty}
                onClick={() => { setDraft(review.songIds); setNotice(""); }}>{undo}</button>
            </div>}
            {visible.length ? <div className="event-song-usage-review-choices">
              {visible.map(song => <label key={song.id}>
                <input type="checkbox" checked={selected.has(song.id)} disabled={!selected.has(song.id) && selected.size >= maxSongs}
                  onChange={event => toggle(song.id, event.currentTarget.checked)} />
                <span><strong>{song.title}</strong>
                  {planned.has(song.id) !== selected.has(song.id) && <small>{selected.has(song.id) ? addedLabel : omittedLabel}</small>}
                  <small>{[song.authors, song.ccliNumber ? `CCLI #${song.ccliNumber}`
                  : translate("events.songUsageReviewMissingCcli")].filter(Boolean).join(" · ")}</small></span>
              </label>)}
            </div> : <p>{translate("events.songUsageReviewNoSongs")}</p>}
            {canEdit && <div className="event-song-usage-review-add">
              <label>{translate("events.songUsageReviewFindSong")}<input type="search" value={query}
                onChange={event => setQuery(event.currentTarget.value)} /></label>
              <label>{translate("events.songUsageReviewAddSong")}<select value="" disabled={!additions.length || selected.size >= maxSongs}
                onChange={event => { if (event.currentTarget.value) toggle(event.currentTarget.value, true); }}>
                <option value="">{translate("events.songUsageReviewChooseSong")}</option>
                {additions.slice(0, maxSearchResults).map(song => <option key={song.id} value={song.id}>{song.title}{song.authors ? " · " + song.authors : ""}</option>)}
              </select></label>
              {additions.length > maxSearchResults && <small>{translate("events.songUsageReviewSearchHint")}</small>}
              {selected.size >= maxSongs && <small>{translate("events.songUsageReviewLimit")}</small>}
            </div>}
          </fieldset>
          {canEdit && <div className="form-actions">
            <button className="button button-primary" type="submit" disabled={busy || conflict || !changed}>{translate("events.songUsageReviewSave")}</button>
            {review.reviewedAt && <button className="button button-secondary" type="button" disabled={busy || conflict}
              onClick={() => void save(null)}>{translate("events.songUsageReviewRestore")}</button>}
          </div>}
        </form>
      </>}
    </>}
  </details>;
}
