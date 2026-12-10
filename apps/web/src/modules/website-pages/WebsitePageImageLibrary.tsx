import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-page-image-library.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Props = Scope & { t: (message: string) => string; onChanged?: () => void };
type Metadata = { label: string; altText: string; credit: string; focalX: number; focalY: number };
type WebsiteImage = Metadata & { id: string; revision: number; contentType: string; byteCount: number; createdAt: string };
type ImageList = { images: WebsiteImage[]; nextOffset: number | null };
type Search = { q: string; offset: number; previous: number[] };
type Upload = { mode: "upload"; metadata: Metadata; file: File | null };
type Edit = { mode: "edit"; metadata: Metadata; image: WebsiteImage };
type Editor = Upload | Edit;

const base = "/api/modules/website-pages/images";
const mimeLabels = { "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" } as const;
type ContentType = keyof typeof mimeLabels;
const maxBytes = 1024 * 1024;
const defaultMetadata: Metadata = { label: "", altText: "", credit: "", focalX: 50, focalY: 50 };
const failedList = "Could not load the website image library.";
const failedImage = "Could not load the website image.";
const failedUpdate = "Could not update the website image.";
const invalidUpload = "Choose a JPEG, PNG or WebP image no larger than 1 MiB.";

function contentType(file: File): ContentType | null {
  if (Object.hasOwn(mimeLabels, file.type)) return file.type as ContentType;
  if (file.type && file.type !== "application/octet-stream") return null;
  if (/\.jpe?g$/i.test(file.name)) return "image/jpeg";
  if (/\.png$/i.test(file.name)) return "image/png";
  return /\.webp$/i.test(file.name) ? "image/webp" : null;
}

async function asBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    raw += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(raw);
}

async function requestImage<T>(
  scope: Scope, path: string, signal: AbortSignal, fallback: string,
  mutation?: { method: "POST" | "PUT" | "DELETE"; body: object },
) {
  const response = await fetch(base + path, {
    signal, cache: "no-store", headers: {
      "x-department-id": scope.departmentId,
      ...(mutation && { "content-type": "application/json", "x-csrf-token": scope.csrfToken }),
    },
    ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.body) }),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok || !data) {
    const error = data?.error;
    throw new Error(response.status < 500 && typeof error === "string" && error.length <= 180 ? error : fallback);
  }
  return data as T;
}

function metadataOf(image: WebsiteImage): Metadata {
  const { label, altText, credit, focalX, focalY } = image;
  return { label, altText, credit, focalX, focalY };
}

function ImagePreview({ editor, departmentId, t }: { editor: Editor; departmentId: string; t: Props["t"] }) {
  const [preview, setPreview] = useState<{ source: File | string; url: string | null } | null>(null);
  const file = editor.mode === "upload" ? editor.file : null;
  const imageId = editor.mode === "edit" ? editor.image.id : "";
  const revision = editor.mode === "edit" ? editor.image.revision : 0;
  const source = file ?? (imageId ? departmentId + ":" + imageId + ":" + revision : "");
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    let url: string | undefined;
    function display(blob: Blob) {
      if (!controller.signal.aborted) {
        url = URL.createObjectURL(blob);
        setPreview({ source, url });
      }
    }
    if (file) display(file);
    else {
      void fetch(base + "/" + encodeURIComponent(imageId) + "/content", {
        signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
      }).then(response => {
        const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
        if (!response.ok || !Object.hasOwn(mimeLabels, mime)) throw new Error(failedImage);
        return response.blob();
      }).then(display).catch(() => {
        if (!controller.signal.aborted) setPreview({ source, url: null });
      });
    }
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, file, imageId, departmentId]);
  if (!source) return null;
  const current = preview?.source === source ? preview : null;
  const { altText, focalX, focalY } = editor.metadata;
  if (!current?.url) return <p role="status">{t(current ? failedImage : "Loading image preview…")}</p>;
  return <figure className="website-image-library-preview">
    <img src={current.url} alt={altText} style={{ objectPosition: focalX + "% " + focalY + "%" }} />
    <figcaption>{t("Crop preview")}</figcaption>
  </figure>;
}

function Library({ departmentId, csrfToken, language, t, onChanged }: Props) {
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ q: "", offset: 0, previous: [] });
  const [listed, setListed] = useState<{ search: Search; data: ImageList } | null>(null);
  const [reload, setReload] = useState(0);
  const [listError, setListError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    setListError("");
    void requestImage<ImageList>({ departmentId, csrfToken, language }, "?" + params, controller.signal, failedList)
      .then(data => { if (!controller.signal.aborted) setListed({ search, data }); })
      .catch(reason => { if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : failedList); });
    return () => controller.abort();
  }, [opened, departmentId, csrfToken, language, search, reload]);

  useEffect(() => () => active.current?.abort(), []);

  async function operate<T>(operation: (scope: Scope, signal: AbortSignal) => Promise<T>, apply: (value: T) => void, fallback: string) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError(""); setStatus("");
    try {
      const value = await operation({ departmentId, csrfToken, language }, controller.signal);
      if (!controller.signal.aborted) apply(value);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function adopt(image: WebsiteImage) {
    setEditor({ mode: "edit", image, metadata: metadataOf(image) });
    setConfirmWithdrawal(false);
  }

  function changeImage(id: string) {
    void operate((scope, signal) => requestImage<WebsiteImage>(scope, "/" + encodeURIComponent(id), signal, failedImage), adopt, failedImage);
  }

  function startUpload() {
    setError(""); setStatus(""); setConfirmWithdrawal(false);
    setEditor({ mode: "upload", file: null, metadata: defaultMetadata });
  }

  function selectFile(file: File | undefined) {
    setError(""); setStatus("");
    if (file && (file.size === 0 || file.size > maxBytes || !contentType(file))) {
      setError(invalidUpload);
      file = undefined;
    }
    setEditor(current => current?.mode === "upload" ? { ...current, file: file ?? null } : current);
  }

  function updateMetadata<K extends keyof Metadata>(key: K, value: Metadata[K]) {
    setEditor(current => current && { ...current, metadata: { ...current.metadata, [key]: value } });
  }

  function changed(message: string) {
    setStatus(message);
    setReload(current => current + 1);
    onChanged?.();
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const metadata = { ...editor.metadata, label: editor.metadata.label.trim(), altText: editor.metadata.altText.trim(), credit: editor.metadata.credit.trim() };
    if (editor.mode === "edit") {
      const { id, revision } = editor.image;
      void operate((scope, signal) => requestImage<WebsiteImage>(scope, "/" + encodeURIComponent(id), signal, failedUpdate, {
        method: "PUT", body: { ...metadata, expectedRevision: revision },
      }), image => { adopt(image); changed("Website image details saved."); }, failedUpdate);
      return;
    }
    const file = editor.file;
    const mime = file ? contentType(file) : null;
    if (!file || !mime) return setError(invalidUpload);
    void operate(async (scope, signal) => {
      const base64 = await asBase64(file);
      signal.throwIfAborted();
      return requestImage<WebsiteImage>(scope, "", signal, failedUpdate, {
        method: "POST", body: { ...metadata, contentType: mime, base64 },
      });
    }, image => { adopt(image); changed("Website image uploaded."); }, failedUpdate);
  }

  function withdraw() {
    if (editor?.mode !== "edit" || !confirmWithdrawal) return;
    const { id, revision } = editor.image;
    void operate((scope, signal) => requestImage<void>(scope, "/" + encodeURIComponent(id), signal, failedUpdate, {
      method: "DELETE", body: { expectedRevision: revision },
    }), () => {
      setEditor(null);
      setConfirmWithdrawal(false);
      setListed(page => page && { ...page, data: { ...page.data, images: page.data.images.filter(image => image.id !== id) } });
      changed("Website image withdrawn.");
    }, failedUpdate);
  }

  const list = listed?.search === search ? listed.data : null;
  const previous = search.previous.at(-1);
  const formatBytes = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const nextOffset = list?.nextOffset ?? null;
  return <details className="module-card website-image-library" onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{t("Website image library")}</summary>
    {opened && <>
      <form className="website-page-actions" onSubmit={event => {
        event.preventDefault();
        setSearch({ q: query.trim(), offset: 0, previous: [] });
      }}>
        <label>{t("Search website images")}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type="submit">{t("Search")}</button>
        <button type="button" disabled={busy} onClick={startUpload}>{t("Add website image")}</button>
      </form>
      {listError && <p role="alert">{t(listError)} <button type="button" onClick={() => setReload(value => value + 1)}>{t("Retry")}</button></p>}
      {error && <p role="alert">{t(error)}</p>}
      {status && <p role="status">{t(status)}</p>}
      <div className="website-image-library-layout">
        <section aria-label={t("Website images")}>
          {!list && !listError && <p role="status">{t("Loading website images…")}</p>}
          {list?.images.length === 0 && <p>{t("No website images match this search.")}</p>}
          {!!list?.images.length && <ul>
            {list.images.map(image => <li key={image.id}>
              <button type="button" disabled={busy} onClick={() => changeImage(image.id)}
                aria-pressed={editor?.mode === "edit" && editor.image.id === image.id}>
                <strong data-no-translate>{image.label || image.altText || t("Untitled website image")}</strong>
                <span>{mimeLabels[image.contentType as ContentType] ?? image.contentType} · {formatBytes.format(image.byteCount / 1024)} KiB</span>
              </button>
            </li>)}
          </ul>}
          {(previous !== undefined || nextOffset !== null) && <div className="website-page-actions">
            <button type="button" disabled={previous === undefined} onClick={() => setSearch({ ...search, offset: previous ?? 0, previous: search.previous.slice(0, -1) })}>{t("Previous page")}</button>
            <button type="button" disabled={nextOffset === null} onClick={() => setSearch({ ...search, offset: nextOffset ?? 0, previous: [...search.previous, search.offset] })}>{t("Next page")}</button>
          </div>}
        </section>
        {editor && <section aria-label={t(editor.mode === "upload" ? "Upload website image" : "Edit website image")}>
          <h3>{t(editor.mode === "upload" ? "Upload website image" : "Edit website image")}</h3>
          <ImagePreview editor={editor} departmentId={departmentId} t={t} />
          <form onSubmit={save}>
            <fieldset disabled={busy || confirmWithdrawal}>
              {editor.mode === "upload" && <>
                <label>{t("Image file")}
                  <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={event => selectFile(event.target.files?.[0])} />
                </label>
                <p>{t("Use a JPEG, PNG or WebP file without embedded metadata, up to 1 MiB, 2,048 pixels per side and 1,000,000 pixels total.")}</p>
              </>}
              <label>{t("Image label")}<input value={editor.metadata.label} maxLength={120} onChange={event => updateMetadata("label", event.target.value)} /></label>
              <label>{t("Alternative text")}<input value={editor.metadata.altText} maxLength={300} onChange={event => updateMetadata("altText", event.target.value)} /></label>
              <p>{t("Leave alternative text empty for decorative images.")}</p>
              <label>{t("Image credit")}<input value={editor.metadata.credit} maxLength={120} onChange={event => updateMetadata("credit", event.target.value)} /></label>
              <div className="website-image-focal-controls">
                <label>{t("Horizontal focal point")}<input type="range" min={0} max={100} value={editor.metadata.focalX} aria-valuetext={editor.metadata.focalX + "%"}
                  onChange={event => updateMetadata("focalX", event.target.valueAsNumber)} /><output>{editor.metadata.focalX}%</output></label>
                <label>{t("Vertical focal point")}<input type="range" min={0} max={100} value={editor.metadata.focalY} aria-valuetext={editor.metadata.focalY + "%"}
                  onChange={event => updateMetadata("focalY", event.target.valueAsNumber)} /><output>{editor.metadata.focalY}%</output></label>
              </div>
              <div className="website-page-actions">
                <button type="submit" className="button button-primary" disabled={editor.mode === "upload" && !editor.file}>
                  {t(editor.mode === "upload" ? "Upload image" : "Save image details")}
                </button>
                {editor.mode === "edit" && <>
                  <button type="button" onClick={() => changeImage(editor.image.id)}>{t("Reload image details")}</button>
                  <button type="button" onClick={() => setConfirmWithdrawal(true)}>{t("Withdraw image")}</button>
                </>}
                <button type="button" onClick={() => { setEditor(null); setError(""); }}>{t("Close")}</button>
              </div>
            </fieldset>
          </form>
          {confirmWithdrawal && <div className="website-image-withdraw" role="group" aria-label={t("Confirm image withdrawal")}>
            <p>{t("Withdrawing this image is permanent. It will disappear from the library and from every published page that uses it.")}</p>
            <div className="website-page-actions">
              <button type="button" disabled={busy} onClick={() => setConfirmWithdrawal(false)}>{t("Cancel")}</button>
              <button type="button" className="button button-danger" disabled={busy} onClick={withdraw}>{t("Withdraw image permanently")}</button>
            </div>
          </div>}
        </section>}
      </div>
    </>}
  </details>;
}

export function WebsitePageImageLibrary(props: Props) {
  return <Library key={props.departmentId} {...props} />;
}
