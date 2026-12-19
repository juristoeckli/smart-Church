import { useEffect, useRef, useState } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-page-assets.css";

export type WebsiteAssetKind = "audio" | "video" | "download";
export type WebsitePageAsset = {
  id: string; revision: number; title: string; fileName: string; kind: WebsiteAssetKind;
  contentType: string; byteCount: number; createdAt: string;
};
export type WebsitePageAssetBlock = { type: "asset"; assetId: string; label: string };
export type WebsitePageAssetList = { assets: WebsitePageAsset[]; nextOffset: number | null };
type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type BlockProps = { block: WebsitePageAssetBlock; scope: Scope; t: Translate; refresh?: number };
type Search = { q: string; offset: number; previous: number[] };
type AssetPreviewState = { key: string; status: "loading" | "error" } | { key: string; status: "ready"; url: string };

const base = "/api/modules/website-pages/assets";
const unavailable = "Website file is unavailable.";
const listFailure = "Could not load the website file library.";
const previewFailure = "Could not load the private file preview.";
const kindLabels = { audio: "Audio file", video: "Video file", download: "Download file" } as const;

export function websiteAssetKindLabel(kind: WebsiteAssetKind, t: Translate) {
  return t(kindLabels[kind]);
}

export function websiteAssetSize(byteCount: number, locale: Scope["language"]) {
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return byteCount >= 1024 * 1024
    ? formatter.format(byteCount / (1024 * 1024)) + " MiB"
    : formatter.format(byteCount / 1024) + " KiB";
}

export async function requestWebsiteAsset<T>(departmentId: string, suffix: string, signal: AbortSignal, fallback: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set("x-department-id", departmentId);
  const response = await fetch(base + suffix, { ...init, signal, headers, cache: "no-store" });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok || !data) {
    const error = data?.error;
    throw new Error(response.status < 500 && typeof error === "string" && error.length <= 180 ? error : fallback);
  }
  return data as T;
}

export function searchWebsiteAssets(departmentId: string, query: string, offset: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q: query, offset: String(offset) });
  return requestWebsiteAsset<WebsitePageAssetList>(departmentId, "?" + params, signal, listFailure);
}

function useAsset(departmentId: string, assetId: string, refresh: number) {
  const key = departmentId + ":" + assetId + ":" + refresh;
  const [result, setResult] = useState<{ key: string; asset: WebsitePageAsset | null } | null>(null);
  useEffect(() => {
    if (!assetId) return;
    const controller = new AbortController();
    void requestWebsiteAsset<WebsitePageAsset>(departmentId, "/" + encodeURIComponent(assetId), controller.signal, unavailable)
      .then(asset => { if (!controller.signal.aborted) setResult({ key, asset }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, asset: null }); });
    return () => controller.abort();
  }, [assetId, departmentId, key]);
  return result?.key === key ? result : null;
}

export function WebsitePageAssetBlockFields({ block, scope, t, refresh = 0, onChange }: BlockProps & { onChange: (block: WebsitePageAssetBlock) => void }) {
  const current = useAsset(scope.departmentId, block.assetId, refresh);
  const [open, setOpen] = useState(!block.assetId);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ q: "", offset: 0, previous: [] });
  const [listed, setListed] = useState<{ key: string; search: Search; data: WebsitePageAssetList | null } | null>(null);
  const listKey = scope.departmentId + ":" + refresh;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void searchWebsiteAssets(scope.departmentId, search.q, search.offset, controller.signal)
      .then(data => { if (!controller.signal.aborted) setListed({ key: listKey, search, data }); })
      .catch(() => { if (!controller.signal.aborted) setListed({ key: listKey, search, data: null }); });
    return () => controller.abort();
  }, [listKey, open, scope.departmentId, search]);

  function findFiles() { setSearch({ q: query.trim(), offset: 0, previous: [] }); }
  const list = listed?.key === listKey && listed.search === search ? listed : null;
  const next = list?.data?.nextOffset ?? null;
  const previous = search.previous.at(-1);
  return <div className="website-asset-block-choices">
    {block.assetId && <p>
      {current?.asset
        ? <><strong data-no-translate>{current.asset.title}</strong> · {websiteAssetKindLabel(current.asset.kind, t)}</>
        : t(current ? unavailable : "Loading website file details…")}
    </p>}
    <details className="website-asset-picker" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t("Choose from the file library")}</summary>
      {open && <>
        <div className="website-page-actions">
          <label>{t("Search website files")}<input type="search" maxLength={160} value={query}
            onChange={event => setQuery(event.target.value)} onKeyDown={event => {
              if (event.key === "Enter") { event.preventDefault(); findFiles(); }
            }} /></label>
          <button type="button" onClick={findFiles}>{t("Search")}</button>
        </div>
        {!list && <p role="status">{t("Loading website files…")}</p>}
        {list && !list.data && <p role="alert">{t(listFailure)} <button type="button" onClick={findFiles}>{t("Retry")}</button></p>}
        {list?.data?.assets.length === 0 && <p>{t("No website files match this search.")}</p>}
        {!!list?.data?.assets.length && <ul className="website-asset-picker-results" aria-label={t("Website files")}>
          {list.data.assets.map(asset => <li key={asset.id}>
            <button type="button" disabled={asset.id === block.assetId} aria-pressed={asset.id === block.assetId} onClick={() => {
              onChange({ ...block, assetId: asset.id }); setOpen(false);
            }}>
              <strong data-no-translate>{asset.title}</strong>
              <small>{websiteAssetKindLabel(asset.kind, t)} · {websiteAssetSize(asset.byteCount, scope.language)}</small>
            </button>
          </li>)}
        </ul>}
        {(previous !== undefined || next !== null) && <div className="website-page-actions">
          <button type="button" disabled={previous === undefined} onClick={() => setSearch({
            ...search, offset: previous ?? 0, previous: search.previous.slice(0, -1),
          })}>{t("Previous page")}</button>
          <button type="button" disabled={next === null} onClick={() => setSearch({
            ...search, offset: next ?? 0, previous: [...search.previous, search.offset],
          })}>{t("Next page")}</button>
        </div>}
      </>}
    </details>
  </div>;
}

export function WebsitePageAssetPreview({ asset, departmentId, t }: { asset: WebsitePageAsset; departmentId: string; t: Translate }) {
  const [preview, setPreview] = useState<AssetPreviewState | null>(null);
  const pending = useRef<AbortController | null>(null);
  const blobUrl = useRef<string | null>(null);
  const key = departmentId + ":" + asset.id + ":" + asset.revision;
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
    blobUrl.current = null;
  }, [key]);

  function hide() {
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
    blobUrl.current = null;
    setPreview(null);
  }

  async function load() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setPreview({ key, status: "loading" });
    try {
      const response = await fetch(base + "/" + encodeURIComponent(asset.id) + "/content", {
        signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
      });
      const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      if (!response.ok || mime !== asset.contentType) throw new Error(previewFailure);
      const blob = await response.blob();
      if (!controller.signal.aborted) {
        const url = URL.createObjectURL(blob);
        blobUrl.current = url;
        setPreview({ key, status: "ready", url });
      }
    } catch {
      if (!controller.signal.aborted) setPreview({ key, status: "error" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const current = preview?.key === key ? preview : null;
  return <div className="website-asset-preview">
    {current?.status === "loading" && <p role="status">{t("Loading private file preview…")}</p>}
    {current?.status === "error" && <p role="alert">{t(previewFailure)}</p>}
    {current?.status === "ready" ? <>
      {asset.kind === "audio" && <audio controls preload="metadata" aria-label={asset.title} src={current.url} />}
      {asset.kind === "video" && <video controls playsInline preload="metadata" aria-label={asset.title} src={current.url} />}
      <div className="website-page-actions">
        <a href={current.url} download={asset.fileName}>{t("Download private copy")}</a>
        <button type="button" onClick={hide}>{t("Close file preview")}</button>
      </div>
    </> : <button type="button" disabled={current?.status === "loading"} onClick={() => void load()}>{t("Load private file preview")}</button>}
  </div>;
}

export function WebsitePageAssetBlockPreview({ block, scope, t, refresh = 0 }: BlockProps) {
  const current = useAsset(scope.departmentId, block.assetId, refresh);
  const asset = current?.asset;
  return <section className="block website-asset-block-preview">
    <h3 data-no-translate>{block.label || asset?.title || t("Website file block")}</h3>
    {!block.assetId ? null : asset ? <>
      <p>{websiteAssetKindLabel(asset.kind, t)} · {websiteAssetSize(asset.byteCount, scope.language)}</p>
      <WebsitePageAssetPreview asset={asset} departmentId={scope.departmentId} t={t} />
    </> : <p role="status">{t(current ? unavailable : "Loading website file details…")}</p>}
  </section>;
}
