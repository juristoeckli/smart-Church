import { useEffect, useRef, useState, type FormEvent } from "react";
import { WebsiteContentImageEditor } from "../../WebsiteContentImageEditor";

type Props = { departmentId: string; csrfToken: string; t: (message: string) => string };
type Fields = { title: string; summary: string; body: string; url: string | null; tagIds: string[] };
type Article = Fields & { id: string; revision: number; publishAt: string | null; unpublishAt: string | null };
type Tag = { id: string; name: string; label: string | null; visible: boolean };
type List = { articles: Article[]; nextOffset: number | null };
type ClockReading = { epoch: number; receivedAt: number };
type ArticlePage = List & { clock: ClockReading };
type Settings = { pageId: string | null; enabled: boolean };
type Mutation = { method: "POST" | "PUT" | "DELETE"; body: object };
const route = "/api/modules/community-feed/website-news";
const endpoint = "/manual-articles";
const empty: Fields = { title: "", summary: "", body: "", url: null, tagIds: [] };
const maxTimerDelay = 2_147_483_647;

async function request<T>(scope: Omit<Props, "t">, path: string, signal: AbortSignal, mutation?: Mutation,
  receiveClock?: (clock: ClockReading) => void) {
  const response = await fetch(route + path, {
    signal, cache: "no-store",
    headers: { "x-department-id": scope.departmentId,
      ...(mutation && { "x-csrf-token": scope.csrfToken, "content-type": "application/json" }) },
    ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.body) }),
  });
  if (response.status === 204) return undefined as T;
  if (receiveClock && response.ok) {
    const epoch = Date.parse(response.headers.get("x-website-news-clock") ?? "");
    receiveClock({ epoch: Number.isFinite(epoch) ? epoch : Date.now(), receivedAt: performance.now() });
  }
  const body = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok) throw new Error(response.status < 500 && typeof body?.error === "string" ? body.error : "Could not update the website article.");
  return body as T;
}

function localDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function isLive(item: Article, now: number) {
  return Boolean(item.publishAt && Date.parse(item.publishAt) <= now && (!item.unpublishAt || Date.parse(item.unpublishAt) > now));
}

function clockTime(clock: ClockReading) {
  return clock.epoch + (performance.now() - clock.receivedAt);
}

function ArticlePanel({ departmentId, csrfToken, t }: Props) {
  const [page, setPage] = useState<ArticlePage | null>(null);
  const [now, setNow] = useState(Date.now);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0 });
  const [draft, setDraft] = useState<(Fields & { id?: string; revision?: number }) | null>(null);
  const [action, setAction] = useState<{ item: Article; type: "publish" | "delete" } | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const scope = { departmentId, csrfToken };
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    let responseClock: ClockReading | undefined;
    void Promise.all([request<List>(scope, endpoint + "?" + params, controller.signal, undefined, reading => { responseClock = reading; }),
      request<{ tags: Tag[] }>(scope, "/tags", controller.signal), request<Settings>(scope, "/settings", controller.signal)])
      .then(([list, topics, site]) => {
        if (!controller.signal.aborted) {
          const clock = responseClock ?? { epoch: Date.now(), receivedAt: performance.now() };
          setPage({ ...list, clock });
          setNow(clockTime(clock));
          setTags(topics.tags);
          setSettings(site);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load standalone website articles."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, search, reload]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!page) return;
    const { articles, clock } = page;
    const boundaries = articles.flatMap(item =>
      [item.publishAt, item.unpublishAt].flatMap(value => value ? [Date.parse(value)] : []));
    let timer: number | undefined;
    function update() {
      const currentTime = clockTime(clock);
      setNow(currentTime);
      const next = Math.min(...boundaries.filter(boundary => boundary > currentTime));
      if (Number.isFinite(next)) timer = window.setTimeout(update, Math.min(maxTimerDelay, Math.ceil(next - currentTime)));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [page]);

  async function mutate(path: string, operation: Mutation, notice: string) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setStatus(""); setError("");
    try {
      await request({ departmentId, csrfToken }, endpoint + path, controller.signal, operation);
      if (!controller.signal.aborted) {
        setDraft(null); setAction(null); setStatus(notice); setReload(value => value + 1);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update the website article.");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const { id, revision, title, summary, body, url, tagIds } = draft;
    const fields = { title, summary, body, url, tagIds };
    void mutate(id ? "/" + id : "", { method: id ? "PUT" : "POST", body: id ? { ...fields, expectedRevision: revision } : fields },
      "Website article draft saved.");
  }
  const options = [...tags, ...(draft?.tagIds ?? []).filter(id => !tags.some(tag => tag.id === id))
    .map(id => ({ id, name: t("Unavailable website topic"), label: null, visible: false }))];
  const next = page?.nextOffset;
  return <section className="community-feed-edit-settings" aria-label={t("Standalone website articles")}>
    {status && <p role="status">{t(status)}</p>}
    {error && <p role="alert">{t(error)} <button type="button" disabled={busy} onClick={() => { setError(""); setReload(count => count + 1); }}>{t("Reload")}</button></p>}
    <form className="community-inline-actions" onSubmit={event => { event.preventDefault(); setSearch({ q: query.trim(), offset: 0 }); }}>
      <label>{t("Search standalone website articles")}<input type="search" value={query} maxLength={120} onChange={e => setQuery(e.target.value)} /></label>
      <button type="submit">{t("Search")}</button>
      <button type="button" disabled={busy || Boolean(draft)} onClick={() => { setAction(null); setDraft(empty); }}>{t("Create website article")}</button>
    </form>
    {settings?.enabled && settings.pageId && page?.articles.some(item => isLive(item, now)) && <a target="_blank" rel="noopener noreferrer"
      href={"/api/public/community-feed/website-news/" + settings.pageId}>{t("Open News page")}</a>}
    {page && (page.articles.length ? <ul>{page.articles.map(item => {
      const live = isLive(item, now);
      return <li key={item.id}><strong data-no-translate>{item.title}</strong>{" · "}{t(live ? "Published" : item.publishAt && Date.parse(item.publishAt) > now ? "Scheduled" : "Draft")}
        {item.publishAt && <time dateTime={item.publishAt}>{" · "}{new Date(item.publishAt).toLocaleString()}</time>}
        <div className="community-inline-actions">
          {live && settings?.enabled && settings.pageId && <a target="_blank" rel="noopener noreferrer"
            href={"/api/public/community-feed/website-news/" + settings.pageId + "/articles/" + item.id}>{t("Open website article")}</a>}
          <button type="button" disabled={busy || Boolean(draft)} onClick={() => { setAction(null); setDraft(item); }}>{t("Edit website article")}</button>
          <button type="button" disabled={busy || Boolean(draft)} onClick={() => { setStart(localDateTime(item.publishAt)); setEnd(localDateTime(item.unpublishAt)); setAction({ item, type: "publish" }); }}>{t("Publish or schedule article")}</button>
          {item.publishAt && <button type="button" disabled={busy} onClick={() => void mutate("/" + item.id + "/withdraw",
            { method: "POST", body: { expectedRevision: item.revision } }, "Website article withdrawn.")}>{t("Withdraw website article")}</button>}
          <button type="button" disabled={busy} onClick={() => void mutate("/" + item.id + "/duplicate",
            { method: "POST", body: { expectedRevision: item.revision } }, "Website article duplicated as a draft.")}>{t("Duplicate website article")}</button>
          <button type="button" disabled={busy} onClick={() => setAction({ item, type: "delete" })}>{t("Delete website article")}</button>
        </div>
      </li>;
    })}</ul> : <p>{t("No standalone website articles found.")}</p>)}
    <div className="community-inline-actions">
      {search.offset > 0 && <button type="button" onClick={() => setSearch({ ...search, offset: Math.max(0, search.offset - 50) })}>{t("Previous page")}</button>}
      {next != null && <button type="button" onClick={() => setSearch({ ...search, offset: next })}>{t("Next page")}</button>}
    </div>
    {draft && <form onSubmit={save}>
      <fieldset disabled={busy}><legend>{t(draft.id ? "Edit website article" : "Create website article")}</legend>
        <label>{t("Website article title")}<input value={draft.title} maxLength={160} required onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
        <label>{t("Website article summary")}<textarea value={draft.summary} maxLength={1000} onChange={e => setDraft({ ...draft, summary: e.target.value })} /></label>
        <label>{t("Website article body")}<textarea rows={6} value={draft.body} maxLength={8000} required onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
        <label>{t("Article website")}<input type="url" value={draft.url ?? ""} maxLength={2000} onChange={e => setDraft({ ...draft, url: e.target.value || null })} /></label>
        {options.length > 0 && <fieldset><legend>{t("Website article topics")}</legend>{options.map(tag => <label key={tag.id}>
          <input type="checkbox" checked={draft.tagIds.includes(tag.id)} disabled={draft.tagIds.length >= 100 && !draft.tagIds.includes(tag.id)}
            onChange={e => setDraft({ ...draft, tagIds: e.target.checked ? [...draft.tagIds, tag.id] : draft.tagIds.filter(id => id !== tag.id) })} />
          <span data-no-translate>{tag.label ?? tag.name}</span>
        </label>)}</fieldset>}
        <button className="button button-primary" type="submit">{t("Save website article draft")}</button>
        <button type="button" onClick={() => setDraft(null)}>{t("Cancel")}</button>
      </fieldset>
    </form>}
    {draft?.id && <WebsiteContentImageEditor key={draft.id} base={route} kind="manual" id={draft.id}
      departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {action && <fieldset disabled={busy}>
      <legend>{t(action.type === "publish" ? "Publish or schedule article" : "Delete website article")}</legend>
      <p data-no-translate>{action.item.title}</p>
      {action.type === "publish" && <>
        <label>{t("Publish at, in your local time")}<input type="datetime-local" step={1} value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>{t("Withdraw at, in your local time")}<input type="datetime-local" step={1} value={end} onChange={e => setEnd(e.target.value)} /></label>
        <p>{t("Leave the publication time blank to publish immediately.")}</p>
      </>}
      <button type="button" onClick={() => {
        const { item, type } = action;
        const publishAt = start ? new Date(start) : null, unpublishAt = end ? new Date(end) : null;
        if (type === "publish" && ((publishAt && !Number.isFinite(+publishAt)) || (unpublishAt && !Number.isFinite(+unpublishAt)))) {
          setError("Enter valid article scheduling times."); return;
        }
        void mutate("/" + item.id + (type === "publish" ? "/publish" : ""), { method: type === "publish" ? "POST" : "DELETE",
          body: { expectedRevision: item.revision, ...(type === "publish" ? {
            publishAt: start === localDateTime(item.publishAt) ? item.publishAt : publishAt?.toISOString() ?? null,
            unpublishAt: end === localDateTime(item.unpublishAt) ? item.unpublishAt : unpublishAt?.toISOString() ?? null,
          } : {}) } },
        type === "publish" ? "Website article publication saved." : "Website article deleted.");
      }}>{t("Confirm")}</button>
      <button type="button" onClick={() => setAction(null)}>{t("Cancel")}</button>
    </fieldset>}
  </section>;
}

export function WebsiteManualNews(props: Props) {
  return <ManualNewsLocation key={props.departmentId} {...props} />;
}

function ManualNewsLocation(props: Props) {
  const [opened, setOpened] = useState(false);
  return <details className="community-feed-edit-settings" onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{props.t("Standalone website articles")}</summary>
    {opened && <ArticlePanel {...props} />}
  </details>;
}
