import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { isGroupAccessChange } from "../../group-access-realtime";
import { subscribeRealtime } from "../../realtime";

export type FeedPostFilterValues = { from: string; through: string; authorId: string; visibility: "" | "location" | "members" | "group" };
export type FeedPostScope = "all" | "mine" | "groups" | "following" | "hidden" | "expired";
export const emptyFeedPostFilters: FeedPostFilterValues = { from: "", through: "", authorId: "", visibility: "" };

type Props = {
  departmentId: string;
  scope: FeedPostScope;
  t: (text: string) => string;
  filters: FeedPostFilterValues;
  onApply: (filters: FeedPostFilterValues) => void;
};

type Author = { id: string; name: string };
type AuthorLookup = { query: string; authors: Author[]; failed: boolean };

const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function isLocalDate(value: string) {
  if (!value) return true;
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function loadAuthors(departmentId: string, query: string, scope: FeedPostScope, signal: AbortSignal) {
  const parameters = new URLSearchParams({ q: query, scope });
  const response = await fetch(`/api/modules/community-feed/post-authors?${parameters}`, {
    headers: { "x-department-id": departmentId }, cache: "no-store", signal,
  });
  const result = await response.json() as { authors?: Author[] } | null;
  if (!response.ok || !Array.isArray(result?.authors)) throw new Error("Could not find authors.");
  return [...new Map(result.authors
    .filter(author => author && typeof author.id === "string" && uuidPattern.test(author.id) && typeof author.name === "string")
    .map(author => [author.id, author])).values()];
}

function LocationFeedPostFilters({ departmentId, scope, t, filters, onApply }: Props) {
  const { from, through, authorId, visibility } = filters;
  const [draft, setDraft] = useState<FeedPostFilterValues>(filters);
  const [authorSearch, setAuthorSearch] = useState("");
  const [lookup, setLookup] = useState<AuthorLookup>();
  const [chosenAuthor, setChosenAuthor] = useState<Author | null>(null);
  const [accessVersion, setAccessVersion] = useState(0);
  const access = useRef(0);
  const errorId = useId();
  const query = authorSearch.trim();

  useEffect(() => {
    setDraft({ from, through, authorId, visibility });
    setChosenAuthor(current => current?.id === authorId ? current : null);
  }, [from, through, authorId, visibility]);

  useEffect(() => subscribeRealtime("core:groups:changed", event => {
    if (event.departmentId !== departmentId || !isGroupAccessChange(event.payload)) return;
    access.current += 1;
    setAccessVersion(access.current);
    setLookup(undefined);
    setChosenAuthor(null);
  }), [departmentId]);

  useEffect(() => {
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && access.current === accessVersion;
    const timer = window.setTimeout(() => {
      void loadAuthors(departmentId, query, scope, controller.signal).then(authors => {
        if (isCurrent()) setLookup({ query, authors, failed: false });
      }).catch(() => {
        if (isCurrent()) setLookup({ query, authors: [], failed: true });
      });
    }, query ? 170 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [accessVersion, departmentId, query, scope]);

  useEffect(() => {
    const match = lookup?.authors.find(author => author.id === draft.authorId);
    if (match) setChosenAuthor(match);
  }, [draft.authorId, lookup]);

  const currentLookup = lookup?.query === query ? lookup : undefined;
  const matchingAuthors = currentLookup?.authors ?? [];
  const optionsContainChoice = matchingAuthors.some(author => author.id === draft.authorId);
  const selectedAuthorLabel = chosenAuthor?.id === draft.authorId ? chosenAuthor.name : t("Selected author");
  const invalidDates = !isLocalDate(draft.from) || !isLocalDate(draft.through);
  const reversedDates = draft.from !== "" && draft.through !== "" && draft.from > draft.through;
  const dateError = invalidDates ? t("Choose valid dates.") : reversedDates ? t("Through must be on or after From.") : "";
  const changed = draft.from !== from || draft.through !== through || draft.authorId !== authorId || draft.visibility !== visibility;
  const canClear = Boolean(draft.from || draft.through || draft.authorId || draft.visibility || changed || authorSearch);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dateError && changed) onApply(draft);
  }

  function clear() {
    setDraft(emptyFeedPostFilters);
    setChosenAuthor(null);
    setAuthorSearch("");
    onApply(emptyFeedPostFilters);
  }

  return <form className="community-feed-filters" aria-label={t("Filter posts")} onSubmit={submit} noValidate>
    <label>{t("From")}
      <input type="date" value={draft.from} aria-invalid={Boolean(dateError)} aria-describedby={dateError ? errorId : undefined}
        onChange={event => setDraft(current => ({ ...current, from: event.target.value }))} />
    </label>
    <label>{t("Through")}
      <input type="date" value={draft.through} aria-invalid={Boolean(dateError)} aria-describedby={dateError ? errorId : undefined}
        onChange={event => setDraft(current => ({ ...current, through: event.target.value }))} />
    </label>
    <label>{t("Search authors")}
      <input type="search" value={authorSearch} maxLength={100} onChange={event => setAuthorSearch(event.target.value)} />
    </label>
    <label>{t("Author")}
      <select value={draft.authorId} onChange={event => {
        const id = event.target.value;
        setChosenAuthor(matchingAuthors.find(author => author.id === id) ?? (chosenAuthor?.id === id ? chosenAuthor : null));
        setDraft(current => ({ ...current, authorId: id }));
      }}>
        <option value="">{t("All authors")}</option>
        {draft.authorId && !optionsContainChoice && <option value={draft.authorId}>{selectedAuthorLabel}</option>}
        {matchingAuthors.map(author => <option key={author.id} value={author.id}>{author.name}</option>)}
      </select>
    </label>
    <label>{t("Post audience")}
      <select value={draft.visibility} onChange={event => setDraft(current => ({
        ...current, visibility: event.target.value as FeedPostFilterValues["visibility"],
      }))}>
        <option value="">{t("All audiences")}</option>
        <option value="location">{t("Everyone in this location")}</option>
        <option value="members">{t("Group members only")}</option>
        <option value="group">{t("Follow group visibility")}</option>
      </select>
    </label>
    <div className="community-inline-actions">
      <button className="community-post-details" type="submit" disabled={Boolean(dateError) || !changed}>{t("Apply filters")}</button>
      <button className="community-post-details" type="button" disabled={!canClear} onClick={clear}>{t("Clear filters")}</button>
    </div>
    {dateError && <p id={errorId} className="community-feed-error" role="alert">{dateError}</p>}
    {currentLookup?.failed ? <p role="status">{t("Could not find authors.")}</p> :
      query && (!currentLookup || !matchingAuthors.length) && <p role="status">{t(currentLookup ? "No matching authors." : "Finding authors…")}</p>}
  </form>;
}

export function FeedPostFilters(props: Props) {
  return <LocationFeedPostFilters key={`${props.departmentId}:${props.scope}`} {...props} />;
}
