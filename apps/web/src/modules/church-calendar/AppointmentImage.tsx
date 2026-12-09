import { useEffect, useRef, useState } from "react";

export type AppointmentImageMetadata = {
  altText: string; credit: string; sourceUrl: string; focalX: number; focalY: number; aiGenerated: boolean;
};
export const emptyAppointmentImageMetadata: AppointmentImageMetadata = {
  altText: "", credit: "", sourceUrl: "", focalX: 50, focalY: 50, aiGenerated: false,
};
type StoredImageMetadata = { metadata: AppointmentImageMetadata; revision: string };
export type AppointmentTemplateImage = StoredImageMetadata & { filename: string; contentType: string };
export type AppointmentDraftImage = { file: File; metadata: AppointmentImageMetadata };
export const appointmentImageTypes = "image/jpeg,image/png,image/gif,image/webp";
const maxImageBytes = 1024 * 1024;

export async function appointmentImageUpload({ file, metadata }: AppointmentDraftImage) {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Could not read the appointment image."));
    reader.readAsDataURL(file);
  });
  return { filename: file.name, contentType: file.type, data, metadata };
}

export function useAppointmentDraftImage(scope: string) {
  const [selection, setSelection] = useState<{ scope: string; image: AppointmentDraftImage | null }>();
  const [transfer, setTransfer] = useState<{ scope: string; error?: string }>();
  const request = useRef<AbortController>(undefined);
  useEffect(() => {
    setSelection((current) => current?.scope === scope ? current : undefined);
    setTransfer((current) => current?.scope === scope ? current : undefined);
    return () => request.current?.abort();
  }, [scope]);
  const image = selection?.scope === scope ? selection.image : undefined;
  const loading = transfer?.scope === scope && !transfer.error;
  const error = transfer?.scope === scope ? transfer.error : undefined;

  function cancel() {
    request.current?.abort();
    request.current = undefined;
    setTransfer(undefined);
  }

  function reset() {
    cancel();
    setSelection(undefined);
  }

  function clear() {
    cancel();
    setSelection({ scope, image: null });
  }

  function select(file: File) {
    cancel();
    if (file.size > maxImageBytes) {
      setTransfer({ scope, error: "Choose an image no larger than 1 MiB." });
    } else if (!file.size || !appointmentImageTypes.split(",").includes(file.type)) {
      setTransfer({ scope, error: "Choose a JPEG, PNG, GIF or WebP image." });
    } else {
      setSelection({ scope, image: { file, metadata: emptyAppointmentImageMetadata } });
    }
  }

  function setMetadata(metadata: AppointmentImageMetadata) {
    setSelection((current) => current?.scope === scope && current.image
      ? { scope, image: { ...current.image, metadata } } : current);
  }

  async function applyTemplateImage(summary: AppointmentTemplateImage | null | undefined, url: string, headers: HeadersInit) {
    cancel();
    if (summary === undefined) return;
    if (summary === null) { clear(); return; }
    const controller = new AbortController();
    request.current = controller;
    setTransfer({ scope });
    try {
      const response = await fetch(url, { headers, cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("The template image could not be loaded.");
      if (response.headers.get("X-Calendar-Image-Revision") !== summary.revision) {
        throw new Error("The template image changed. Reopen the template list and apply it again.");
      }
      const blob = await response.blob();
      if (!blob.size || blob.size > maxImageBytes || blob.type !== summary.contentType || !appointmentImageTypes.split(",").includes(blob.type)) {
        throw new Error("The template image is unavailable.");
      }
      if (controller.signal.aborted) return;
      setSelection({ scope, image: { file: new File([blob], summary.filename, { type: blob.type }), metadata: summary.metadata } });
      setTransfer(undefined);
    } catch (reason) {
      if (!controller.signal.aborted) setTransfer({ scope, error: reason instanceof Error ? reason.message : "The template image could not be loaded." });
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }

  return { image, loading, error, reset, clear, select, setMetadata, cancel, applyTemplateImage };
}

function useImagePreview(file?: Blob) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) { setUrl(undefined); return; }
    const url = URL.createObjectURL(file);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return url;
}

function ImagePreviews({ url, metadata }: { url: string; metadata: AppointmentImageMetadata }) {
  const objectPosition = metadata.focalX + "% " + metadata.focalY + "%";
  return <div className="calendar-image-crop-previews">
    <div><span>Landscape preview</span><img src={url} alt={metadata.altText} style={{ objectPosition }} /></div>
    <div><span>Square preview</span><img src={url} alt="" style={{ objectPosition }} /></div>
  </div>;
}

function ImageMetadataFields({ metadata, onChange, disabled, validateSource }: {
  metadata: AppointmentImageMetadata; onChange: (metadata: AppointmentImageMetadata) => void; disabled?: boolean; validateSource?: boolean;
}) {
  return <fieldset className="calendar-image-metadata-fields" disabled={disabled}>
    <legend>Image information</legend>
    <label>Alternative text<input maxLength={300} value={metadata.altText}
      onChange={(event) => onChange({ ...metadata, altText: event.target.value })} /></label>
    <small>Describe the image for screen reader users. Leave blank if the image is decorative.</small>
    <label>Image credit<input maxLength={120} value={metadata.credit}
      onChange={(event) => onChange({ ...metadata, credit: event.target.value })} /></label>
    <label>Image source link<input type={validateSource ? "url" : "text"} inputMode="url" maxLength={1000} value={metadata.sourceUrl}
      onChange={(event) => onChange({ ...metadata, sourceUrl: event.target.value })} placeholder="https://" /></label>
    <label className="church-calendar-check"><input type="checkbox" checked={metadata.aiGenerated}
      onChange={(event) => onChange({ ...metadata, aiGenerated: event.target.checked })} /> AI-generated image</label>
    <div className="calendar-image-focus">
      <label>Horizontal focus ({metadata.focalX}%)<input type="range" min={0} max={100} value={metadata.focalX}
        onChange={(event) => onChange({ ...metadata, focalX: Number(event.target.value) })} /></label>
      <label>Vertical focus ({metadata.focalY}%)<input type="range" min={0} max={100} value={metadata.focalY}
        onChange={(event) => onChange({ ...metadata, focalY: Number(event.target.value) })} /></label>
    </div>
  </fieldset>;
}

export function NewAppointmentImage({ file, metadata, onChange, onRemove, disabled }: {
  file: File; metadata: AppointmentImageMetadata; onChange: (metadata: AppointmentImageMetadata) => void; disabled?: boolean;
  onRemove?: () => void;
}) {
  const url = useImagePreview(file);
  return <section className="calendar-image-settings wide" aria-label="New appointment image">
    <strong>{file.name}</strong>
    {url && <ImagePreviews url={url} metadata={metadata} />}
    <ImageMetadataFields metadata={metadata} onChange={onChange} disabled={disabled} validateSource />
    {onRemove && <div className="calendar-image-actions"><button type="button" className="button button-secondary"
      onClick={onRemove} disabled={disabled}>Remove draft image</button></div>}
  </section>;
}

export function SavedAppointmentImage({ imageUrl, departmentId, csrfToken, editable, busy, isRecurring, onRemove }: {
  imageUrl: string; departmentId: string; csrfToken: string; editable: boolean; busy: boolean; isRecurring: boolean; onRemove: () => void;
}) {
  const [stored, setStored] = useState<StoredImageMetadata>();
  const [draft, setDraft] = useState<AppointmentImageMetadata>();
  const [file, setFile] = useState<Blob>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const lifetime = useRef<AbortController>(undefined);
  const url = useImagePreview(file);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setStored(undefined);
    setDraft(undefined);
    setFile(undefined);
    setError("");
    const options = { headers: { "x-department-id": departmentId }, signal: controller.signal };
    void Promise.all([
      fetch(imageUrl + "/metadata", options).then(async (response) => {
        if (!response.ok) throw new Error("This appointment image is unavailable.");
        return response.json() as Promise<StoredImageMetadata>;
      }),
      fetch(imageUrl, options).then(async (response) => {
        if (!response.ok) throw new Error("This appointment image is unavailable.");
        return { blob: await response.blob(), revision: response.headers.get("X-Calendar-Image-Revision") };
      }),
    ]).then(([metadata, image]) => {
      if (controller.signal.aborted) return;
      if (metadata.revision !== image.revision) throw new Error("This appointment image changed while loading.");
      setStored(metadata);
      setFile(image.blob);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Appointment image could not be loaded.");
    });
    return () => controller.abort();
  }, [departmentId, imageUrl, revision]);

  async function save() {
    if (!stored || !draft || saving) return;
    const signal = lifetime.current?.signal;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(imageUrl + "/metadata", {
        method: "PATCH", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ revision: stored.revision, metadata: draft }), signal,
      });
      const body = await response.json().catch(() => ({})) as StoredImageMetadata & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Image information could not be saved.");
      if (signal?.aborted) return;
      setStored(body);
      setDraft(undefined);
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Image information could not be saved.");
    } finally {
      if (!signal?.aborted) setSaving(false);
    }
  }

  const metadata = draft ?? stored?.metadata;
  return <section className="calendar-image-settings wide" aria-label="Appointment image">
    {error && <p role="alert">{error}</p>}
    {!stored && !error && <p role="status">Loading the appointment image…</p>}
    {metadata && url && (draft ? <ImagePreviews url={url} metadata={metadata} /> : <figure className="calendar-image-display">
      <img src={url} alt={metadata.altText} style={{ objectPosition: metadata.focalX + "% " + metadata.focalY + "%" }} />
      {(metadata.credit || metadata.sourceUrl || metadata.aiGenerated) && <figcaption>
        {metadata.aiGenerated && <span>AI-generated image</span>}
        {metadata.sourceUrl ? <a target="_blank" rel="noreferrer" href={metadata.sourceUrl}>{metadata.credit || "Image source"}</a> : metadata.credit && <span>{metadata.credit}</span>}
      </figcaption>}
    </figure>)}
    {editable && stored && draft && <>
      {isRecurring && <small>Image information applies to the whole appointment series.</small>}
      <ImageMetadataFields metadata={draft} onChange={setDraft} disabled={busy || saving} />
      <div className="calendar-image-actions">
        <button type="button" className="button button-primary" onClick={() => void save()} disabled={busy || saving}>{saving ? "Saving…" : "Save image information"}</button>
        <button type="button" className="button button-secondary" disabled={busy || saving} onClick={() => { setDraft(undefined); setError(""); }}>Cancel image edit</button>
        {error && <button type="button" className="button button-secondary" disabled={busy || saving}
          onClick={() => setRevision((value) => value + 1)}>Reload image information</button>}
      </div>
    </>}
    {editable && stored && !draft && <div className="calendar-image-actions">
      <button type="button" className="button button-secondary" onClick={() => setDraft(stored.metadata)} disabled={busy}>Edit image information</button>
      <button type="button" className="button button-secondary" onClick={onRemove} disabled={busy}>Remove image</button>
    </div>}
    {!stored && error && <button type="button" className="button button-secondary" onClick={() => setRevision((value) => value + 1)}>Reload image</button>}
  </section>;
}
