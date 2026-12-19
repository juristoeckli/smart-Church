import { useEffect, useRef, useState } from "react";
import { preparePersonPortrait } from "./modules/people-records/prepare-person-portrait";
import "./website-content-image.css";

type Metadata = { altText: string; credit: string; focalX: number; focalY: number; aiGenerated: boolean };
type ImageInfo = Metadata & { contentType: string; byteCount: number };
type State = { revision: number; image: ImageInfo | null };
type Props = {
  base: string; kind: "linked" | "manual" | "imported"; id: string;
  departmentId: string; csrfToken: string; t: (message: string) => string;
};
const types = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxBytes = 1024 * 1024;
const empty: Metadata = { altText: "", credit: "", focalX: 50, focalY: 50, aiGenerated: false };

async function encodeImage(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let raw = "";
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(raw);
}

async function prepareImage(file: File) {
  // Canvas reconstruction removes embedded source metadata and limits the stored raster.
  for (const dimension of [1280, 768, 480]) {
    try { return await preparePersonPortrait(file, dimension, maxBytes); }
    catch (error) {
      if (dimension === 480 || (error instanceof Error && error.message !== "The portrait could not be prepared.")) throw error;
    }
  }
  throw new Error("Could not prepare website image.");
}

function metadata(image: ImageInfo | null): Metadata {
  if (!image) return empty;
  const { altText, credit, focalX, focalY, aiGenerated } = image;
  return { altText, credit, focalX, focalY, aiGenerated };
}

function ContentImageFields({ base, kind, id, departmentId, csrfToken, t }: Props) {
  const path = base + "/images/" + kind + "/" + encodeURIComponent(id);
  const [state, setState] = useState<State | null>(null);
  const [values, setValues] = useState<Metadata>(empty);
  const [savedBlob, setSavedBlob] = useState<Blob | null>(null);
  const [replacement, setReplacement] = useState<Blob | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const active = useRef<AbortController | null>(null);
  const source = replacement ?? savedBlob;

  useEffect(() => {
    setError(""); setStatus(""); setConflict(false); setState(null); setReplacement(null); setSavedBlob(null); setBusy(true);
    const controller = new AbortController();
    active.current = controller;
    void (async () => {
      const response = await fetch(path, { signal: controller.signal, headers: { "x-department-id": departmentId }, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load website image.");
      const current = await response.json() as State;
      if (controller.signal.aborted) return;
      setState(current); setValues(metadata(current.image));
      if (!current.image) return;
      const content = await fetch(path + "/content", { signal: controller.signal, headers: { "x-department-id": departmentId }, cache: "no-store" });
      if (!content.ok || !types.has(content.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "")) throw new Error("Could not load website image.");
      const blob = await content.blob();
      if (!controller.signal.aborted) setSavedBlob(blob);
    })().catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load website image.");
    }).finally(() => {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [path, departmentId, reload]);

  useEffect(() => {
    if (!source) { setUrl(""); return; }
    const objectUrl = URL.createObjectURL(source);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [source]);
  useEffect(() => () => active.current?.abort(), []);

  async function choose(file: File | undefined) {
    if (!file || active.current) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(""); setStatus(""); setConfirmRemove(false);
    try {
      const blob = await prepareImage(file);
      if (!controller.signal.aborted) setReplacement(blob);
    } catch {
      if (!controller.signal.aborted) setError("Could not prepare website image.");
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function edit<K extends keyof Metadata>(key: K, value: Metadata[K]) {
    setValues(current => ({ ...current, [key]: value }));
  }

  async function mutate(remove = false) {
    if (!state || active.current || conflict || (!remove && !source)) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setStatus(""); setError("");
    try {
      const body = remove ? { expectedRevision: state.revision } : {
        expectedRevision: state.revision, contentType: source!.type, base64: await encodeImage(source!), ...values,
      };
      if (controller.signal.aborted) return;
      const response = await fetch(path, { method: remove ? "DELETE" : "PUT", signal: controller.signal, cache: "no-store",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => null) as (State & { error?: string }) | null;
      if (!response.ok) {
        if (response.status === 409) setConflict(true);
        throw new Error(response.status === 409 ? "Website image changed. Reload before saving." : "Could not save website image.");
      }
      if (!data || typeof data.revision !== "number") throw new Error("Could not save website image.");
      if (!controller.signal.aborted) {
        setState(data); setValues(metadata(data.image)); setSavedBlob(remove ? null : source);
        setReplacement(null); setConfirmRemove(false); setStatus(remove ? "Website image removed." : "Website image saved.");
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save website image.");
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const changed = Boolean(replacement || (state?.image && JSON.stringify(values) !== JSON.stringify(metadata(state.image))));
  return <section className="website-content-image-editor" aria-label={t("Website preview image")} aria-busy={busy}>
    {status && <p role="status">{t(status)}</p>}
    {error && <p role="alert">{t(error)} <button type="button" disabled={busy} onClick={() => setReload(value => value + 1)}>{t("Reload website image")}</button></p>}
    {!state && !error && <p role="status">{t("Loading website image…")}</p>}
    {state && <fieldset disabled={busy || conflict}>
      {url && <figure><img src={url} alt={values.altText} style={{ objectPosition: values.focalX + "% " + values.focalY + "%" }} />
        <figcaption>{t("Crop preview")}</figcaption></figure>}
      <label>{t("Choose website image")}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        const file = event.target.files?.[0]; event.target.value = ""; void choose(file);
      }} /></label>
      <p>{t("JPEG, PNG or WebP. Images are prepared without embedded metadata, up to 1 MiB.")}</p>
      {(source || state.image) && <>
        <label>{t("Alternative text")}<input value={values.altText} maxLength={300} onChange={e => edit("altText", e.target.value)} /></label>
        <label>{t("Image credit")}<input value={values.credit} maxLength={120} onChange={e => edit("credit", e.target.value)} /></label>
        <div className="website-content-image-focus">
          <label>{t("Horizontal focus")}<input type="range" min={0} max={100} value={values.focalX} onChange={e => edit("focalX", Number(e.target.value))} />{values.focalX}%</label>
          <label>{t("Vertical focus")}<input type="range" min={0} max={100} value={values.focalY} onChange={e => edit("focalY", Number(e.target.value))} />{values.focalY}%</label>
        </div>
        <label><input type="checkbox" checked={values.aiGenerated} onChange={e => edit("aiGenerated", e.target.checked)} /> {t("AI-generated image")}</label>
      </>}
      <div className="community-inline-actions">
        <button className="button button-primary" type="button" disabled={!changed || !source} onClick={() => void mutate()}>{t("Save website image")}</button>
        {changed && <button type="button" onClick={() => { setReplacement(null); setValues(metadata(state.image)); }}>{t("Cancel image changes")}</button>}
        {state.image && !confirmRemove && <button type="button" onClick={() => setConfirmRemove(true)}>{t("Remove website image")}</button>}
        {confirmRemove && <><span>{t("Remove this website preview image?")}</span><button type="button" onClick={() => void mutate(true)}>{t("Confirm")}</button><button type="button" onClick={() => setConfirmRemove(false)}>{t("Cancel")}</button></>}
      </div>
    </fieldset>}
  </section>;
}

export function WebsiteContentImageEditor(props: Props) {
  const [open, setOpen] = useState(false);
  return <details className="website-content-image" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{props.t("Website preview image")}</summary>
    {open && <ContentImageFields key={props.departmentId + ":" + props.base + ":" + props.kind + ":" + props.id} {...props} />}
  </details>;
}
