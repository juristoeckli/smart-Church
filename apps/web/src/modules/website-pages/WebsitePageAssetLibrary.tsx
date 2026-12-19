import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import {
  requestWebsiteAsset, searchWebsiteAssets, websiteAssetKindLabel, websiteAssetSize, WebsitePageAssetPreview,
  type WebsiteAssetKind, type WebsitePageAsset, type WebsitePageAssetList,
} from "./WebsitePageAssetBlock";
import "./website-page-assets.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Props = Scope & { t: (message: string) => string; onChanged?: () => void };
type Search = { q: string; offset: number; previous: number[] };
type Upload = { mode: "upload"; title: string; kind: WebsiteAssetKind; file: File | null };
type Edit = { mode: "edit"; title: string; asset: WebsitePageAsset };
type Editor = Upload | Edit;

const maxSize = 25 * 1024 * 1024;
const fileUse = { audio: "Play as audio", video: "Play as video", download: "Offer as a download" } as const;
const accepts: Partial<Record<WebsiteAssetKind, string>> = { audio: ".mp3,audio/mpeg", video: ".mp4,video/mp4" };
const mediaTypes: Partial<Record<WebsiteAssetKind, string>> = { audio: "audio/mpeg", video: "video/mp4" };
const guide = {
  audio: "Choose an MP3 file up to 25 MiB.", video: "Choose an MP4 file up to 25 MiB.", download: "Choose a file up to 25 MiB.",
} as const;
const listErrorMessage = "Could not load the website file library.";
const loadErrorMessage = "Could not load the website file.";
const saveErrorMessage = "Could not update the website file.";
const invalidSize = "Choose a file from 1 byte to 25 MiB.";

function AssetLibrary({ departmentId, csrfToken, language, t, onChanged }: Props) {
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ q: "", offset: 0, previous: [] });
  const [listed, setListed] = useState<{ search: Search; data: WebsitePageAssetList } | null>(null);
  const [reload, setReload] = useState(0);
  const [listError, setListError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setListError("");
    void searchWebsiteAssets(departmentId, search.q, search.offset, controller.signal)
      .then(data => { if (!controller.signal.aborted) setListed({ search, data }); })
      .catch(reason => { if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : listErrorMessage); });
    return () => controller.abort();
  }, [opened, departmentId, search, reload]);

  useEffect(() => () => inFlight.current?.abort(), []);

  async function operate<T>(call: (signal: AbortSignal) => Promise<T>, done: (value: T) => void, fallback: string) {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await call(controller.signal);
      if (!controller.signal.aborted) done(result);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function adopted(asset: WebsitePageAsset) {
    setEditor({ mode: "edit", asset, title: asset.title });
    setConfirmWithdrawal(false);
  }

  function openAsset(id: string) {
    void operate(signal => requestWebsiteAsset<WebsitePageAsset>(departmentId, "/" + encodeURIComponent(id), signal, loadErrorMessage),
      adopted, loadErrorMessage);
  }

  function startUpload() {
    setError(""); setNotice(""); setConfirmWithdrawal(false);
    setEditor({ mode: "upload", kind: "download", title: "", file: null });
  }

  function selectedFile(file: File | undefined) {
    setError(""); setNotice("");
    if (file && (file.size === 0 || file.size > maxSize)) {
      setError(invalidSize);
      file = undefined;
    }
    setEditor(current => current?.mode === "upload" ? { ...current, file: file ?? null } : current);
  }

  function changed(message: string) {
    setNotice(message);
    setReload(value => value + 1);
    onChanged?.();
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const title = editor.title.trim();
    if (editor.mode === "upload") {
      const file = editor.file;
      if (!file || file.size === 0 || file.size > maxSize) { setError(invalidSize); return; }
      const search = new URLSearchParams({ filename: file.name, ...(title && { title }) });
      const type = mediaTypes[editor.kind];
      void operate(signal => requestWebsiteAsset<WebsitePageAsset>(departmentId, "?" + search, signal, saveErrorMessage, {
        method: "POST", body: file, headers: {
          "content-type": "application/vnd.smart-church.resource",
          "x-csrf-token": csrfToken,
          "x-website-asset-kind": editor.kind,
          ...(type && { "x-resource-content-type": type }),
        },
      }), asset => { adopted(asset); changed("Website file uploaded."); }, saveErrorMessage);
      return;
    }

    const { id, revision } = editor.asset;
    void operate(signal => requestWebsiteAsset<WebsitePageAsset>(departmentId, "/" + encodeURIComponent(id), signal, saveErrorMessage, {
      method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
      body: JSON.stringify({ title, expectedRevision: revision }),
    }), asset => { adopted(asset); changed("Website file title saved."); }, saveErrorMessage);
  }

  function withdraw() {
    if (editor?.mode !== "edit" || !confirmWithdrawal) return;
    const { id, revision } = editor.asset;
    void operate(signal => requestWebsiteAsset<void>(departmentId, "/" + encodeURIComponent(id), signal, saveErrorMessage, {
      method: "DELETE", headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
      body: JSON.stringify({ expectedRevision: revision }),
    }), () => {
      setEditor(null);
      setConfirmWithdrawal(false);
      setListed(page => page && { ...page, data: { ...page.data, assets: page.data.assets.filter(asset => asset.id !== id) } });
      changed("Website file withdrawn.");
    }, saveErrorMessage);
  }

  const list = listed?.search === search ? listed.data : null;
  const previous = search.previous.at(-1);
  const next = list?.nextOffset ?? null;
  const editorTitle = editor?.mode === "upload" ? "Upload website file" : "Edit website file";
  return <details className="module-card website-asset-library" onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{t("Website file library")}</summary>
    {opened && <>
      <form className="website-page-actions" onSubmit={event => {
        event.preventDefault();
        setSearch({ q: query.trim(), offset: 0, previous: [] });
      }}>
        <label>{t("Search website files")}<input type="search" maxLength={160} value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type="submit">{t("Search")}</button>
        <button type="button" disabled={busy} onClick={startUpload}>{t("Add website file")}</button>
      </form>
      {listError && <p role="alert">{t(listError)} <button type="button" onClick={() => setReload(value => value + 1)}>{t("Retry")}</button></p>}
      {error && <p role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      <div className="website-asset-library-layout">
        <section aria-label={t("Website files")}>
          {!list && !listError && <p role="status">{t("Loading website files…")}</p>}
          {list?.assets.length === 0 && <p>{t("No website files match this search.")}</p>}
          {!!list?.assets.length && <ul className="website-asset-library-list">
            {list.assets.map(asset => <li key={asset.id}>
              <button type="button" disabled={busy} aria-pressed={editor?.mode === "edit" && editor.asset.id === asset.id} onClick={() => openAsset(asset.id)}>
                <strong data-no-translate>{asset.title}</strong>
                <small>{websiteAssetKindLabel(asset.kind, t)} · {websiteAssetSize(asset.byteCount, language)}</small>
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
        </section>
        {editor && <section aria-label={t(editorTitle)}>
          <h3>{t(editorTitle)}</h3>
          {editor.mode === "edit" && <>
            <p><span data-no-translate>{editor.asset.fileName}</span> · {websiteAssetKindLabel(editor.asset.kind, t)} · {websiteAssetSize(editor.asset.byteCount, language)}</p>
            <WebsitePageAssetPreview asset={editor.asset} departmentId={departmentId} t={t} />
          </>}
          <form onSubmit={save}>
            <fieldset disabled={busy || confirmWithdrawal}>
              {editor.mode === "upload" && <>
                <label>{t("File use")}
                  <select value={editor.kind} onChange={event => {
                    const kind = event.target.value as WebsiteAssetKind;
                    setEditor({ ...editor, kind, file: null }); setError("");
                  }}>
                    {Object.entries(fileUse).map(([kind, label]) => <option key={kind} value={kind}>{t(label)}</option>)}
                  </select>
                </label>
                <label>{t("Website file")}
                  <input key={editor.kind} type="file" accept={accepts[editor.kind]} required onChange={event => selectedFile(event.target.files?.[0])} />
                </label>
                <p>{t(guide[editor.kind])}</p>
              </>}
              <label>{t("File title")}
                <input value={editor.title} maxLength={160} required={editor.mode === "edit"} onChange={event => {
                  setEditor({ ...editor, title: event.target.value }); setNotice("");
                }} />
              </label>
              <div className="website-page-actions">
                <button type="submit" className="button button-primary" disabled={editor.mode === "upload" ? !editor.file : !editor.title.trim() || editor.title.trim() === editor.asset.title}>
                  {t(editor.mode === "upload" ? "Upload file" : "Save file title")}
                </button>
                {editor.mode === "edit" && <>
                  <button type="button" onClick={() => openAsset(editor.asset.id)}>{t("Reload file details")}</button>
                  <button type="button" onClick={() => setConfirmWithdrawal(true)}>{t("Withdraw file")}</button>
                </>}
                <button type="button" onClick={() => { setEditor(null); setError(""); setNotice(""); }}>{t("Close")}</button>
              </div>
            </fieldset>
          </form>
          {confirmWithdrawal && <div className="website-asset-withdraw" role="group" aria-label={t("Confirm file withdrawal")}>
            <p>{t("Withdrawing this file is permanent. It will disappear from the library and from every published page that uses it.")}</p>
            <div className="website-page-actions">
              <button type="button" disabled={busy} onClick={() => setConfirmWithdrawal(false)}>{t("Cancel")}</button>
              <button type="button" className="button button-danger" disabled={busy} onClick={withdraw}>{t("Withdraw file permanently")}</button>
            </div>
          </div>}
        </section>}
      </div>
    </>}
  </details>;
}

export function WebsitePageAssetLibrary(props: Props) {
  return <AssetLibrary key={props.departmentId} {...props} />;
}
