import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "../../module-registry";
import { translationsForModule } from "../translations";
import { preparePersonPortrait } from "./prepare-person-portrait";

type Props = {
  departmentId: string; csrfToken: string; language: UserLanguage; cardId: string;
  onClose: () => void; onChange: () => void;
};
type Portrait = { contentType: string; altText: string; credit: string };
type PortraitState = { cardRevision: number; publishedAt: string | null; portrait: Portrait | null };
const translations = translationsForModule("people-records");
const maxBytes = 1024 * 1024;
const errors = new Set([
  "Website People portrait settings changed. Reload before saving.",
  "Website People card changed. Reload before saving.",
  "This location is read-only.",
  "Choose a valid portrait image.",
  "Enter alternative text for this portrait.",
]);

function usePreview(image: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!image) { setUrl(""); return; }
    const prepared = URL.createObjectURL(image);
    setUrl(prepared);
    return () => URL.revokeObjectURL(prepared);
  }, [image]);
  return url;
}

async function toData(image: Blob) {
  const data = new Uint8Array(await image.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < data.length; offset += 16_384) {
    chunks.push(String.fromCharCode(...data.subarray(offset, offset + 16_384)));
  }
  return btoa(chunks.join(""));
}

export function WebsitePeoplePortrait({ departmentId, csrfToken, language, cardId, onClose, onChange }: Props) {
  const t = (value: string) => translateModuleText(value, translations, language);
  const endpoint = "/api/modules/people-records/website-people/cards/" + cardId + "/portrait";
  const [state, setState] = useState<PortraitState | null>(null);
  const [existing, setExisting] = useState<Blob | null>(null);
  const [candidate, setCandidate] = useState<Blob | null>(null);
  const [altText, setAltText] = useState("");
  const [credit, setCredit] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const action = useRef<AbortController | null>(null);
  const fileRequest = useRef(0);
  const preview = usePreview(candidate ?? existing);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setState(null);
    setCandidate(null);
    setExisting(null);
    const headers = { "x-department-id": departmentId };
    void fetch(endpoint, { headers, cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Could not load website portrait.");
      const data = await response.json() as PortraitState;
      if (controller.signal.aborted) return;
      setState(data);
      setAltText(data.portrait?.altText ?? "");
      setCredit(data.portrait?.credit ?? "");
      if (!data.portrait) return;
      const picture = await fetch(endpoint + "/image", { headers, cache: "no-store", signal: controller.signal });
      if (picture.ok) {
        const image = await picture.blob();
        if (!controller.signal.aborted) setExisting(image);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load website portrait.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [departmentId, endpoint, reload]);

  useEffect(() => () => {
    action.current?.abort();
    fileRequest.current += 1;
  }, []);

  async function selectFile(file: File | undefined) {
    const request = ++fileRequest.current;
    setError("");
    setNotice("");
    if (!file) { setCandidate(null); return; }
    setBusy(true);
    try {
      const image = await preparePersonPortrait(file, 480, maxBytes);
      if (request === fileRequest.current) setCandidate(image);
    } catch (reason) {
      if (request === fileRequest.current) {
        setCandidate(null);
        setError(reason instanceof Error ? reason.message : "The portrait could not be prepared.");
      }
    } finally {
      if (request === fileRequest.current) setBusy(false);
    }
  }

  async function save(remove: boolean) {
    if (!state || action.current || busy) return;
    const image = candidate ?? existing;
    if (!remove && !image) return;
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = remove
        ? { expectedRevision: state.cardRevision }
        : { expectedRevision: state.cardRevision, base64: await toData(image!), contentType: image!.type, altText: altText.trim(), credit: credit.trim() };
      if (controller.signal.aborted) return;
      const response = await fetch(endpoint, {
        method: remove ? "DELETE" : "PUT", cache: "no-store", signal: controller.signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null) as (PortraitState & { error?: unknown }) | null;
      if (controller.signal.aborted) return;
      if (!response.ok || !data) {
        throw new Error(typeof data?.error === "string" && (errors.has(data.error) || response.status === 409)
          ? data.error : "Could not save website portrait.");
      }
      setState(data);
      setExisting(remove ? null : image);
      setCandidate(null);
      setConfirmRemove(false);
      if (remove) { setAltText(""); setCredit(""); }
      setNotice(remove ? "Website portrait removed." : "Website portrait saved.");
      onChange();
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save website portrait.");
    } finally {
      if (action.current === controller) action.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  const changed = Boolean(candidate || (state?.portrait
    && (altText.trim() !== state.portrait.altText || credit.trim() !== state.portrait.credit)));
  return <section className="module-card website-people-portrait" aria-label={t("Website card portrait")} aria-busy={busy || loading}>
    <h4>{t("Website card portrait")}</h4>
    {error && <div><p role="alert">{t(error)}</p>
      <button type="button" onClick={() => setReload(value => value + 1)} disabled={busy || loading}>{t("Reload website portrait")}</button>
    </div>}
    {notice && <p role="status">{t(notice)}</p>}
    {preview && <img style={{ maxWidth: "min(12rem, 100%)", maxHeight: "12rem" }} src={preview} alt={altText.trim() || t("Portrait preview")} />}
    {state && <form onSubmit={submit}>
      <fieldset disabled={loading || busy}>
        <legend>{t("Approved website image")}</legend>
        <label>{t("Choose a portrait image")}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
          void selectFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} /></label>
        <label>{t("Alternative text")}<input maxLength={300} value={altText} onChange={e => setAltText(e.target.value)} /></label>
        <label>{t("Image credit")}<input maxLength={120} value={credit} onChange={e => setCredit(e.target.value)} /></label>
        <div className="community-inline-actions">
          <button className="button button-primary" type="submit" disabled={!changed}>{t("Save website portrait")}</button>
          {state.portrait && <button type="button" onClick={() => setConfirmRemove(true)}>{t("Remove website portrait")}</button>}
          <button type="button" onClick={onClose}>{t("Close portrait editor")}</button>
        </div>
      </fieldset>
    </form>}
    {!state && <button type="button" onClick={onClose}>{t("Close portrait editor")}</button>}
    {confirmRemove && <div className="community-inline-actions">
      <button type="button" disabled={busy} onClick={() => void save(true)}>{t("Confirm portrait removal")}</button>
      <button type="button" disabled={busy} onClick={() => setConfirmRemove(false)}>{t("Cancel")}</button>
    </div>}
  </section>;
}
