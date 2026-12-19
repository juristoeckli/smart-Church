import { useEffect, useState } from "react";
import { WebsiteContentImageEditor } from "../../WebsiteContentImageEditor";

type Props = { departmentId: string; csrfToken: string; t: (message: string) => string; sourceGeneration?: number };
type Item = { id: string; title: string };
type Page = { items: Item[]; nextOffset: number | null };
const base = "/api/modules/community-feed/website-news";

function ImportedImageList({ departmentId, csrfToken, t, sourceGeneration }: Props) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0, previous: [] as number[] });
  const [page, setPage] = useState<Page | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError(""); setSelected(null); setPage(null);
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void fetch(base + "/images/imported-items?" + params.toString(), {
      signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
    }).then(async response => {
      if (!response.ok) throw new Error("Could not load imported website posts.");
      const result = await response.json() as Page;
      if (!controller.signal.aborted) setPage(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load imported website posts.");
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [departmentId, search, sourceGeneration, reload]);

  const previous = search.previous.at(-1), next = page?.nextOffset;
  return <section aria-label={t("Imported website post images")} aria-busy={busy}>
    <form className="community-inline-actions" onSubmit={event => { event.preventDefault(); setSearch({ q: query.trim(), offset: 0, previous: [] }); }}>
      <label>{t("Search imported website posts")}<input type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} /></label>
      <button type="submit" disabled={busy}>{t("Search")}</button>
    </form>
    {error && <p role="alert">{t(error)} <button type="button" disabled={busy} onClick={() => setReload(value => value + 1)}>{t("Reload")}</button></p>}
    {busy && <p role="status">{t("Loading imported website posts…")}</p>}
    {page && (page.items.length ? <ul>{page.items.map(item => <li key={item.id}>
      <button type="button" aria-pressed={selected?.id === item.id} onClick={() => setSelected(item)} data-no-translate>{item.title}</button>
    </li>)}</ul> : <p>{t("No imported website posts match this search.")}</p>)}
    <div className="community-inline-actions">
      {previous !== undefined && <button type="button" disabled={busy} onClick={() => setSearch({ ...search, offset: previous, previous: search.previous.slice(0, -1) })}>{t("Previous page")}</button>}
      {next != null && <button type="button" disabled={busy} onClick={() => setSearch({ ...search, offset: next, previous: [...search.previous, search.offset] })}>{t("Next page")}</button>}
    </div>
    {selected && <section><h4 data-no-translate>{selected.title}</h4><WebsiteContentImageEditor key={selected.id}
      base={base} kind="imported" id={selected.id} departmentId={departmentId} csrfToken={csrfToken} t={t} /></section>}
  </section>;
}

export function WebsiteImportedNewsImages(props: Props) {
  const [open, setOpen] = useState(false);
  return <details className="community-feed-edit-settings" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{props.t("Imported website post images")}</summary>
    {open && <ImportedImageList key={props.departmentId} {...props} />}
  </details>;
}
