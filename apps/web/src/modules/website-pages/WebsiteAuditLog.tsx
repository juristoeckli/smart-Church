import { useEffect, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-audit-log.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Entry = {
  id: string;
  createdAt: string;
  actorName: string | null;
  category: string;
  action: string;
  objectId: string | null;
  objectKind: string | null;
  title: string | null;
  publishedAtChange: boolean | null;
  livePath: string | null;
};
type AuditList = { entries: Entry[]; total: number; offset: number; limit: number };
type Filters = { category: string; action: string; q: string };
type Query = Filters & { offset: number };
const pageSize = 50;
const emptyFilters: Filters = { category: "", action: "", q: "" };
const initialQuery: Query = { ...emptyFilters, offset: 0 };
const categories: Record<string, string> = {
  page: "Website page", native: "Native website content", "sidebar-element": "Sidebar element", "sidebar-group": "Sidebar grouping",
  redirect: "Website redirect", image: "Image", asset: "Hosted media or download", "contact-form": "Contact form", settings: "Settings", user: "User",
};
const actions: Record<string, string> = {
  created: "Created", updated: "Updated", published: "Published", withdrawn: "Withdrawn", deleted: "Deleted",
  archived: "Archived", restored: "Restored", cleared: "Cleared", granted: "Granted", revoked: "Revoked",
};

const objectKinds: Record<string, string> = {
  site: "Website settings", identity: "Public website identity", appearance: "Website design", branding: "Website branding",
  layout: "Website header and footer", sharing: "Website content sharing", "sidebar-defaults": "Sidebar defaults", analytics: "Website visitor statistics",
  "calendar-source": "Calendar website settings", "groups-source": "Groups directory settings", "news-source": "News page settings", "news-import": "News import settings", "news-tags": "News tags",
  "calendar-imported": "Imported appointment", "calendar-manual": "Standalone appointment", "group-linked": "Linked group", "group-manual": "Standalone group",
  "news-imported": "Imported news item", "news-manual": "Standalone news article",
};

function safeLivePath(path: string | null, siteId: string | null | undefined) {
  if (!path || !siteId || !/^[a-f0-9-]{36}$/i.test(siteId) || /[\\\s\x00-\x1f]/.test(path)) return null;
  try {
    const url = new URL(path, window.location.origin);
    if (!path.startsWith("/") || url.origin !== window.location.origin || url.hash) return null;
    const bases = ["/api/public/website-pages/" + siteId, "/api/public/website-content/" + siteId];
    if (!bases.some(base => url.pathname === base || url.pathname.startsWith(base + "/"))) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

function AuditRows({ entries, siteId, locale, t }: { entries: Entry[]; siteId?: string | null; locale: string; t: Translate }) {
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return <div className="website-audit-table-wrap">
    <table>
      <thead><tr>
        <th scope="col">{t("Date and time")}</th><th scope="col">{t("Changed by")}</th>
        <th scope="col">{t("Action")}</th><th scope="col">{t("Content or setting")}</th>
        <th scope="col">{t("Publication at change")}</th><th scope="col">{t("Current public page")}</th>
      </tr></thead>
      <tbody>{entries.map(entry => {
        const livePath = safeLivePath(entry.livePath, siteId);
        const date = new Date(entry.createdAt);
        return <tr key={entry.id}>
          <td>{Number.isFinite(date.getTime()) ? <time dateTime={date.toISOString()} title={date.toISOString()}>{formatter.format(date)}</time> : "—"}</td>
          <td>{entry.actorName ? <span data-no-translate>{entry.actorName}</span> : t("Unknown user")}</td>
          <td>{t(actions[entry.action] ?? entry.action)}</td>
          <td><small>{t(categories[entry.category] ?? entry.category)}</small>
            {entry.objectKind && objectKinds[entry.objectKind] && <div>{t(objectKinds[entry.objectKind]!)}</div>}
            {entry.title && <div data-no-translate>{entry.title}</div>}
          </td>
          <td>{entry.publishedAtChange === null ? "—" : t(entry.publishedAtChange ? "Published" : "Not published")}</td>
          <td>{livePath ? <a href={livePath} target="_blank" rel="noopener noreferrer">{t("Open live page")}</a> : "—"}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export function WebsiteAuditLog({ scope, request, siteId, t }: {
  scope: Scope;
  request: <Result>(scope: Scope, path: string, signal: AbortSignal) => Promise<Result>;
  siteId?: string | null;
  t: Translate;
}) {
  const { departmentId, csrfToken, language } = scope;
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [query, setQuery] = useState<Query>(initialQuery);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ departmentId: string; query: Query; reload: number; data: AuditList } | null>(null);
  const [failure, setFailure] = useState<{ departmentId: string; query: Query; reload: number } | null>(null);
  const data = result?.departmentId === departmentId && result.query === query && result.reload === reload ? result.data : null;
  const failed = failure?.departmentId === departmentId && failure.query === query && failure.reload === reload;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ offset: String(query.offset), limit: String(pageSize) });
    if (query.category) params.set("category", query.category);
    if (query.action) params.set("action", query.action);
    if (query.q) params.set("q", query.q);
    void request<AuditList>({ departmentId, csrfToken, language }, "/audit-log?" + params, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setResult({ departmentId, query, reload, data });
        setFailure(null);
      })
      .catch(() => { if (!controller.signal.aborted) setFailure({ departmentId, query, reload }); });
    return () => controller.abort();
  }, [open, departmentId, csrfToken, language, request, query, reload]);

  function apply(event: FormEvent) {
    event.preventDefault();
    setQuery({ ...filters, q: filters.q.trim(), offset: 0 });
  }
  const total = data?.total ?? 0;
  const number = new Intl.NumberFormat(language ?? "en");

  return <details className="module-card website-audit-log" open={open} onToggle={event => {
    setOpen(event.currentTarget.open);
    if (event.currentTarget.open) setReload(value => value + 1);
  }}>
    <summary>{t("Website audit log")}</summary>
    {open && <section aria-label={t("Website audit log")}>
      <form className="website-audit-filters" onSubmit={apply}>
        <label>{t("Category")}<select value={filters.category} onChange={event => setFilters({ ...filters, category: event.target.value })}>
          <option value="">{t("All categories")}</option>
          {Object.entries(categories).map(([key, title]) => <option key={key} value={key}>{t(title)}</option>)}
        </select></label>
        <label>{t("Action")}<select value={filters.action} onChange={event => setFilters({ ...filters, action: event.target.value })}>
          <option value="">{t("All actions")}</option>
          {Object.entries(actions).map(([key, title]) => <option key={key} value={key}>{t(title)}</option>)}
        </select></label>
        <label>{t("Search audit log")}<input type="search" maxLength={120} value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} /></label>
        <button type="submit">{t("Apply filters")}</button>
        <button type="button" onClick={() => { setFilters(emptyFilters); setQuery({ ...initialQuery }); }}>{t("Clear filters")}</button>
        <button type="button" onClick={() => setReload(value => value + 1)}>{t("Refresh")}</button>
      </form>
      {failed ? <p role="alert">{t("Could not load the website audit log.")}</p> : !data ? <p role="status">{t("Loading…")}</p> : <>
        {data.entries.length ? <AuditRows entries={data.entries} siteId={siteId} locale={language ?? "en"} t={t} />
          : <p>{t("No audit log entries match these filters.")}</p>}
        <nav className="website-page-actions website-audit-pagination" aria-label={t("Audit log pages")}>
          <span role="status">{data.entries.length ? number.format(data.offset + 1) + "–" + number.format(data.offset + data.entries.length) : "0"} / {number.format(total)}</span>
          <button type="button" disabled={query.offset === 0} onClick={() => setQuery({ ...query, offset: Math.max(0, query.offset - pageSize) })}>{t("Previous page")}</button>
          <button type="button" disabled={data.offset + data.entries.length >= total || data.entries.length === 0} onClick={() => setQuery({ ...query, offset: data.offset + data.limit })}>{t("Next page")}</button>
        </nav>
      </>}
    </section>}
  </details>;
}
