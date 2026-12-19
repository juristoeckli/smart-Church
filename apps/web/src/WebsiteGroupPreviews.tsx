import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "./module-registry";
import { translationsForModule } from "./modules/translations";
import "./website-groups-settings.css";
import { WebsiteContentImageEditor } from "./WebsiteContentImageEditor";

type Props = { departmentId: string; csrfToken: string; language: UserLanguage; onOpenSource: (groupId: string) => void };
type Preview = { previewTitle: string | null; previewSummary: string | null; hidden: boolean; revision: number };
type Group = Preview & { groupId: string; sourceName: string; sourceSummary: string };
type Directory = { groups: Group[]; nextOffset: number | null };
type Draft = { previewTitle: string; previewSummary: string; hidden: boolean };
const endpoint = "/api/modules/community/website-groups/editor-groups";
const translations = translationsForModule("core-groups");

function draftFor(group: Preview): Draft {
  return { previewTitle: group.previewTitle ?? "", previewSummary: group.previewSummary ?? "", hidden: group.hidden };
}

function PreviewEditor({ departmentId, csrfToken, language, onOpenSource }: Props) {
  const t = (phrase: string) => translateModuleText(phrase, translations, language);
  const [page, setPage] = useState<Directory | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0, previous: [] as number[] });
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<Group | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const writes = useRef<AbortController | null>(null);

  function choose(group: Group) {
    setSelected(group);
    setDraft(draftFor(group));
    setError("");
    setNotice("");
    setConflict(false);
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const parameters = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void fetch(endpoint + "?" + parameters, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error("Could not load Website Groups previews.");
      const data = await response.json() as Directory;
      if (controller.signal.aborted) return;
      setPage(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load Website Groups previews.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [departmentId, search, revision]);

  useEffect(() => () => writes.current?.abort(), []);

  function startSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelected(null);
    setDraft(null);
    setNotice("");
    setError("");
    setSearch({ q: query.trim(), offset: 0, previous: [] });
  }

  async function save(reset = false) {
    if (!selected || !draft || pending || writes.current || conflict) return;
    const controller = new AbortController();
    writes.current = controller;
    setPending(true);
    setError("");
    setNotice("");
    const payload = {
      expectedRevision: selected.revision,
      previewTitle: reset ? null : draft.previewTitle.trim() || null,
      previewSummary: reset ? null : draft.previewSummary.trim() || null,
      hidden: reset ? false : draft.hidden,
    };
    try {
      const response = await fetch(endpoint + "/" + selected.groupId + "/preview", {
        method: "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        cache: "no-store", signal: controller.signal, body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null) as (Preview & { error?: unknown }) | null;
      if (controller.signal.aborted) return;
      if (!response.ok || !result) {
        if (response.status === 409 || response.status === 404) setConflict(true);
        throw new Error(typeof result?.error === "string" && response.status < 500
          ? result.error : "Could not save the website group preview.");
      }
      const group = { ...selected, ...result };
      setPage(current => current && ({ ...current, groups: current.groups.map(row => row.groupId === group.groupId ? group : row) }));
      setSelected(group);
      setDraft(draftFor(group));
      setNotice(reset ? "Website group preview reset." : "Website group preview saved.");
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save the website group preview.");
    } finally {
      if (writes.current === controller) writes.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const changed = Boolean(selected && draft && (
    selected.previewTitle !== (draft.previewTitle.trim() || null)
    || selected.previewSummary !== (draft.previewSummary.trim() || null) || selected.hidden !== draft.hidden
  ));
  const previous = search.previous.at(-1);
  const next = page?.nextOffset;

  return <section className="website-groups-panel" aria-label={t("Website group previews")} aria-busy={loading || pending}>
    <p>{t("Edit how imported public groups appear in the website directory.")}</p>
    <form className="community-inline-actions" onSubmit={startSearch}>
      <label>{t("Search website groups")}<input type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} /></label>
      <button type="submit" className="button button-secondary" disabled={pending}>{t("Search")}</button>
    </form>
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {loading && <p role="status">{t("Loading website group previews…")}</p>}
    {error && <button type="button" className="button button-secondary" disabled={pending || loading} onClick={() => {
      setSelected(null); setDraft(null); setError(""); setConflict(false); setRevision(value => value + 1);
    }}>{t("Reload website group previews")}</button>}
    {page && (page.groups.length ? <ul>
      {page.groups.map(group => <li key={group.groupId}>
        <button type="button" className="button button-secondary" disabled={pending || loading}
          aria-pressed={selected?.groupId === group.groupId} onClick={() => choose(group)}>
          <span data-no-translate>{group.previewTitle ?? group.sourceName}</span>
          {group.hidden && <> · {t("Hidden on website")}</>}
        </button>
      </li>)}
    </ul> : <p>{t("No imported public groups match this search.")}</p>)}
    <div className="community-inline-actions">
      {previous !== undefined && <button type="button" disabled={pending || loading} onClick={() => {
        setSelected(null); setDraft(null); setSearch({ ...search, offset: previous, previous: search.previous.slice(0, -1) });
      }}>{t("Previous page")}</button>}
      {next != null && <button type="button" disabled={pending || loading} onClick={() => {
        setSelected(null); setDraft(null); setSearch({ ...search, offset: next, previous: [...search.previous, search.offset] });
      }}>{t("Next page")}</button>}
    </div>
    {selected && draft && <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={pending || conflict}>
        <legend data-no-translate>{selected.sourceName}</legend>
        <button className="button button-secondary" type="button" onClick={() => onOpenSource(selected.groupId)}>{t("Open original group")}</button>
        <label>{t("Website preview title")}
          <input value={draft.previewTitle} placeholder={selected.sourceName} maxLength={120}
            onChange={event => setDraft({ ...draft, previewTitle: event.target.value })} />
        </label>
        <label>{t("Website preview description")}
          <textarea value={draft.previewSummary} placeholder={selected.sourceSummary} maxLength={1000} rows={4}
            onChange={event => setDraft({ ...draft, previewSummary: event.target.value })} />
        </label>
        <label><input type="checkbox" checked={draft.hidden} onChange={event => setDraft({ ...draft, hidden: event.target.checked })} /> {t("Hide this group on the website")}</label>
        <div className="community-inline-actions">
          <button className="button button-primary" type="submit" disabled={!changed}>{t("Save website group preview")}</button>
          <button className="button button-secondary" type="button" disabled={!selected.previewTitle && !selected.previewSummary && !selected.hidden}
            onClick={() => void save(true)}>{t("Reset website group preview")}</button>
        </div>
      </fieldset>
    </form>}
    {selected && <WebsiteContentImageEditor key={selected.groupId} base="/api/modules/community/website-groups" kind="linked"
      id={selected.groupId} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
  </section>;
}

export function WebsiteGroupPreviews(props: Props) {
  return <WebsiteGroupPreviewsLocation key={props.departmentId} {...props} />;
}

function WebsiteGroupPreviewsLocation(props: Props) {
  const [started, setStarted] = useState(false);
  return <details className="group-tag-controls website-groups-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{translateModuleText("Website group previews", translations, props.language)}</summary>
    {started && <PreviewEditor {...props} />}
  </details>;
}
