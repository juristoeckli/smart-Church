import { useEffect, useState } from "react";
import type { WebsiteNativeContentTarget } from "@smart-church/contracts";
import "./website-editorial-blocks.css";

type Family = "calendar" | "groups" | "news";
type Choice = { target: WebsiteNativeContentTarget; title: string; detail?: string };
type Result = { items: Choice[]; nextOffset: number | null };
type Search = { q: string; offset: number; previous: number[] };
type Translate = (message: string) => string;

const labels: Record<Family, string> = { calendar: "Calendar appointments", groups: "Groups", news: "News" };
const firstSearch: Search = { q: "", offset: 0, previous: [] };

function familyOf(target: WebsiteNativeContentTarget | null): Family {
  return target?.kind.startsWith("group-") ? "groups" : target?.kind.startsWith("news-") ? "news" : "calendar";
}

function targetKey(value: WebsiteNativeContentTarget) {
  return [value.sourceId, value.kind, value.id, value.occurrence ?? ""].join(":");
}

export function NativeDestination({ departmentId, target, select, t }: {
  departmentId: string; target: WebsiteNativeContentTarget | null; select: (target: WebsiteNativeContentTarget | null) => void; t: Translate;
}) {
  const [open, setOpen] = useState(!target);
  const [family, setFamily] = useState<Family>(() => familyOf(target));
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>(firstSearch);
  const [result, setResult] = useState<{ scope: string; family: Family; search: Search; data: Result | null } | null>(null);
  const [picked, setPicked] = useState<{ departmentId: string; choice: Choice } | null>(null);
  const [lookup, setLookup] = useState<{ key: string; choice: Choice | null } | null>(null);
  const selectedKey = target && targetKey(target);
  const lookupKey = departmentId + ":" + selectedKey;
  const alreadyPicked = Boolean(selectedKey && picked?.departmentId === departmentId && targetKey(picked.choice.target) === selectedKey);
  useEffect(() => {
    if (!target || alreadyPicked) return;
    const controller = new AbortController();
    async function readSelected(value: WebsiteNativeContentTarget) {
      let offset: number | null = 0;
      while (offset !== null && !controller.signal.aborted) {
        const params = new URLSearchParams({ family: familyOf(value), q: value.id, offset: String(offset) });
        const response = await fetch("/api/modules/website-pages/native-link-targets?" + params, {
          signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
        });
        if (!response.ok) throw Error("Could not load native content destinations.");
        const data = await response.json() as Result;
        const match = data.items.find(choice => targetKey(choice.target) === targetKey(value));
        if (match) return match;
        offset = data.nextOffset !== null && data.nextOffset > offset ? data.nextOffset : null;
      }
      return null;
    }
    void readSelected(target).then(choice => {
      if (!controller.signal.aborted) setLookup({ key: lookupKey, choice });
    }).catch(() => {
      if (!controller.signal.aborted) setLookup({ key: lookupKey, choice: null });
    });
    return () => controller.abort();
  }, [departmentId, target, alreadyPicked, lookupKey]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ family, q: search.q, offset: String(search.offset) });
    void fetch("/api/modules/website-pages/native-link-targets?" + params, {
      signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
    }).then(response => {
      if (!response.ok) throw new Error("Could not load native content destinations.");
      return response.json() as Promise<Result>;
    }).then(data => {
      if (!controller.signal.aborted) setResult({ scope: departmentId, family, search, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ scope: departmentId, family, search, data: null });
    });
    return () => controller.abort();
  }, [departmentId, family, open, search]);

  function find() { setSearch({ ...firstSearch, q: query.trim() }); }
  const current = result?.scope === departmentId && result.family === family && result.search === search ? result : null;
  const known = lookup?.key === lookupKey ? lookup : null;
  const selected = alreadyPicked ? picked?.choice : known?.choice ?? current?.data?.items.find(choice => targetKey(choice.target) === selectedKey);
  const previous = search.previous.at(-1);
  const next = current?.data?.nextOffset ?? null;
  return <div className="website-editorial-destination">
    {target && <div className="website-page-actions">
      <p>{selected ? <strong data-no-translate>{selected.title}</strong> : <>{t("Selected native content")} · {t(labels[familyOf(target)])}
        <small data-no-translate> · {target.id}</small></>}
        {selected?.detail ? <small data-no-translate> · {selected.detail}</small> : target.occurrence && <small data-no-translate> · {target.occurrence}</small>}
      </p>
      <button type="button" onClick={() => { select(null); setOpen(true); }}>{t("Clear destination")}</button>
    </div>}
    {target && !selected && known && <p>{t("The selected content may be unpublished or unavailable. Choose another destination to replace it.")}</p>}
    {target && !selected && !known && <p role="status">{t("Loading choices…")}</p>}
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t("Choose native content")}</summary>
      {open && <>
        <div className="website-page-actions">
          <label>{t("Content family")}<select value={family} onChange={event => {
            setFamily(event.target.value as Family); setQuery(""); setSearch({ ...firstSearch });
          }}>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>
          <label>{t("Search native content")}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); find(); } }} /></label>
          <button type="button" onClick={find}>{t("Search")}</button>
        </div>
        {!current && <p role="status">{t("Loading choices…")}</p>}
        {current && !current.data && <p role="alert">{t("Could not load native content destinations.")} <button type="button" onClick={find}>{t("Retry")}</button></p>}
        {current?.data?.items.length === 0 && <p>{t("No native content matches this search.")}</p>}
        {!!current?.data?.items.length && <ul className="website-editorial-destination-list" aria-label={t("Native content destinations")}>
          {current.data.items.map(choice => {
            const key = targetKey(choice.target);
            return <li key={key}>
              <button type="button" aria-pressed={key === selectedKey} disabled={key === selectedKey} onClick={() => {
                setPicked({ departmentId, choice }); select(choice.target); setOpen(false);
              }}><span data-no-translate>{choice.title}</span>{(choice.detail || choice.target.occurrence) && <small data-no-translate>{choice.detail || choice.target.occurrence}</small>}</button>
            </li>;
          })}
        </ul>}
        {(previous !== undefined || next !== null) && <div className="website-page-actions">
          <button type="button" disabled={previous === undefined} onClick={() => setSearch({ ...search, offset: previous ?? 0, previous: search.previous.slice(0, -1) })}>{t("Previous page")}</button>
          <button type="button" disabled={next === null} onClick={() => setSearch({ ...search, offset: next ?? 0, previous: [...search.previous, search.offset] })}>{t("Next page")}</button>
        </div>}
      </>}
    </details>
  </div>;
}
