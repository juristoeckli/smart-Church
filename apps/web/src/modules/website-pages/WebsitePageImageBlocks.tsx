import { useEffect, useState } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-page-image-blocks.css";

export type ImageBlock = { type: "image"; label: string; imageId: string };
export type GalleryBlock = { type: "gallery"; label: string; imageIds: string[] };
type Block = ImageBlock | GalleryBlock;
type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Props = { block: Block; scope: Scope; t: (message: string) => string; refresh?: number };
type Asset = { id: string; revision: number; label: string; altText: string; credit: string; focalX: number; focalY: number };
type AssetPage = { images: Asset[]; nextOffset: number | null };
type Search = { q: string; offset: number; previous: number[] };

const base = "/api/modules/website-pages/images";
const maxImages = 12;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const allowedMimes = new Set(["image/jpeg", "image/png", "image/webp"]);
const unavailable = "Unavailable website image";
const libraryError = "Could not load the website image library.";

function selectedIds(block: Block) {
  return block.type === "gallery" ? block.imageIds : block.imageId ? [block.imageId] : [];
}

function imageName(asset: Asset, t: Props["t"]) {
  return asset.label || asset.altText || t("Untitled website image");
}

async function readJson<T>(departmentId: string, path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(base + path, { signal, cache: "no-store", headers: { "x-department-id": departmentId } });
  if (!response.ok) throw new Error(libraryError);
  return response.json() as Promise<T>;
}

function useSelectedAssets(departmentId: string, ids: string[], refresh: number) {
  const idsKey = [...new Set(ids.filter(id => uuid.test(id)))].sort().join(",");
  const requestKey = departmentId + ":" + idsKey + ":" + refresh;
  const [result, setResult] = useState<{ key: string; assets: Map<string, Asset | null> } | null>(null);
  useEffect(() => {
    if (!idsKey) return;
    const controller = new AbortController();
    const selected = idsKey.split(",");
    void Promise.all(selected.map(async (id): Promise<[string, Asset | null]> => {
      const asset = await readJson<Asset>(departmentId, "/" + id, controller.signal).catch(() => null);
      return [id, asset];
    })).then(entries => {
      if (!controller.signal.aborted) setResult({ key: requestKey, assets: new Map(entries) });
    });
    return () => controller.abort();
  }, [departmentId, idsKey, requestKey]);
  return result?.key === requestKey ? result.assets : null;
}

function AssetPicker({ open, selected, maxed, departmentId, t, refresh, onToggle, onSelect }: {
  open: boolean; selected: string[]; maxed: boolean; departmentId: string; t: Props["t"]; refresh: number;
  onToggle: (open: boolean) => void; onSelect: (asset: Asset) => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ q: "", offset: 0, previous: [] });
  const [result, setResult] = useState<{ search: Search; data: AssetPage | null } | null>(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void readJson<AssetPage>(departmentId, "?" + params, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ search, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ search, data: null });
    });
    return () => controller.abort();
  }, [departmentId, open, refresh, search]);

  const page = result?.search === search ? result : null;
  const next = page?.data?.nextOffset ?? null;
  const previous = search.previous.at(-1);
  const nextSearch = () => setSearch({ q: query.trim(), offset: 0, previous: [] });
  return <details className="website-image-block-picker" open={open} onToggle={event => onToggle(event.currentTarget.open)}>
    <summary>{t("Choose from the image library")}</summary>
    {open && <>
      <div className="website-page-actions">
        <label>{t("Search website images")}<input type="search" maxLength={120} value={query}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); nextSearch(); } }} /></label>
        <button type="button" onClick={nextSearch}>{t("Search")}</button>
      </div>
      {!page && <p role="status">{t("Loading website images…")}</p>}
      {page && !page.data && <p role="alert">{t(libraryError)} <button type="button" onClick={nextSearch}>{t("Retry")}</button></p>}
      {page?.data?.images.length === 0 && <p>{t("No website images match this search.")}</p>}
      {!!page?.data?.images.length && <ul className="website-image-block-options" aria-label={t("Website images")}>
        {page.data.images.map(asset => {
          const added = selected.includes(asset.id);
          return <li key={asset.id}><button type="button" disabled={added || maxed} aria-pressed={added} onClick={() => onSelect(asset)}>
            <span data-no-translate>{imageName(asset, t)}</span>{added && <small>{t("Selected image")}</small>}
          </button></li>;
        })}
      </ul>}
      {(previous !== undefined || next !== null) && <div className="website-page-actions">
        <button type="button" disabled={previous === undefined} onClick={() => setSearch({ ...search, offset: previous ?? 0, previous: search.previous.slice(0, -1) })}>{t("Previous page")}</button>
        <button type="button" disabled={next === null} onClick={() => setSearch({ ...search, offset: next ?? 0, previous: [...search.previous, search.offset] })}>{t("Next page")}</button>
      </div>}
    </>}
  </details>;
}

export function WebsitePageImageBlockFields({ block, scope, t, onChange, refresh = 0 }: Props & { onChange: (block: Block) => void }) {
  const ids = selectedIds(block);
  const assets = useSelectedAssets(scope.departmentId, ids, refresh);
  const [open, setOpen] = useState(ids.length === 0);
  const [picked, setPicked] = useState<Asset | null>(null);
  function select(asset: Asset) {
    if (ids.includes(asset.id)) return;
    setPicked(asset);
    if (block.type === "image") {
      onChange({ ...block, imageId: asset.id });
      setOpen(false);
    } else if (block.imageIds.length < maxImages) {
      onChange({ ...block, imageIds: [...block.imageIds, asset.id] });
    }
  }
  function move(position: number, direction: -1 | 1) {
    if (block.type !== "gallery") return;
    const next = [...block.imageIds];
    [next[position], next[position + direction]] = [next[position + direction]!, next[position]!];
    onChange({ ...block, imageIds: next });
  }
  return <div className="website-image-block-fields">
    {block.type === "gallery" && <p>{t("A gallery contains 1 to 12 images in the order shown.")}</p>}
    {!!ids.length && <ol className="website-image-block-selection" aria-label={t(block.type === "gallery" ? "Gallery order" : "Selected image")}>
      {ids.map((id, position) => {
        const asset = assets ? assets.get(id) : picked?.id === id ? picked : null;
        const name = asset ? imageName(asset, t) : t(assets ? unavailable : "Loading image details…");
        return <li key={id}>
          <strong data-no-translate>{name}</strong>
          {block.type === "gallery" && <div className="website-page-actions">
            <button type="button" disabled={position === 0} onClick={() => move(position, -1)}>{t("Move image up")}</button>
            <button type="button" disabled={position + 1 === ids.length} onClick={() => move(position, 1)}>{t("Move image down")}</button>
            <button type="button" disabled={ids.length === 1} onClick={() => onChange({ ...block, imageIds: ids.filter(assetId => assetId !== id) })}>{t("Remove image")}</button>
          </div>}
        </li>;
      })}
    </ol>}
    <AssetPicker open={open} onToggle={setOpen} selected={ids} maxed={block.type === "gallery" && ids.length >= maxImages}
      departmentId={scope.departmentId} t={t} refresh={refresh} onSelect={select} />
  </div>;
}

function AssetPreview({ asset, departmentId, t, refresh }: { asset: Asset; departmentId: string; t: Props["t"]; refresh: number }) {
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ key: string; href: string | null } | null>(null);
  const { id, revision, altText, credit, focalX, focalY } = asset;
  const imageKey = departmentId + ":" + id + ":" + revision + ":" + refresh;
  function observe(node: HTMLElement | null) {
    if (!node || visible) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { observer.disconnect(); setVisible(true); }
    }, { rootMargin: "180px" });
    observer.observe(node);
    return () => observer.disconnect();
  }
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let href: string | undefined;
    void fetch(base + "/" + encodeURIComponent(id) + "/content", {
      signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
    }).then(response => {
      const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      if (!response.ok || !allowedMimes.has(mime)) throw new Error(unavailable);
      return response.blob();
    }).then(blob => {
      if (!controller.signal.aborted) {
        href = URL.createObjectURL(blob);
        setPreview({ key: imageKey, href });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setPreview({ key: imageKey, href: null });
    });
    return () => { controller.abort(); if (href) URL.revokeObjectURL(href); };
  }, [departmentId, id, imageKey, visible]);
  const current = preview?.key === imageKey ? preview : null;
  return <figure ref={observe} className="website-image-block-figure">
    {current?.href
      ? <img src={current.href} alt={altText} style={{ objectPosition: focalX + "% " + focalY + "%" }} />
      : <div className="website-image-block-placeholder">{t(current ? unavailable : "Loading image preview…")}</div>}
    {current?.href && credit && <figcaption data-no-translate>{credit}</figcaption>}
  </figure>;
}

export function WebsitePageImageBlockPreview({ block, scope, t, refresh = 0 }: Props) {
  const ids = selectedIds(block);
  const assets = useSelectedAssets(scope.departmentId, ids, refresh);
  if (!ids.length && !block.label) return null;
  return <section className="website-image-block-preview">
    {block.label && <h3 data-no-translate>{block.label}</h3>}
    {ids.length > 0 && !assets && <p role="status">{t("Loading image details…")}</p>}
    {assets && <div className={block.type === "gallery" ? "website-image-block-gallery" : undefined}>
      {ids.map(id => {
        const asset = assets.get(id);
        return asset
          ? <AssetPreview key={id} asset={asset} departmentId={scope.departmentId} t={t} refresh={refresh} />
          : <p key={id}>{t(unavailable)}</p>;
      })}
    </div>}
  </section>;
}
