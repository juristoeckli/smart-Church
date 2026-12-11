import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import { WebsitePageImageBlockFields, WebsitePageImageBlockPreview } from "./WebsitePageImageBlocks";
import "./website-site-branding.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Props = Scope & { refresh?: number; publicEnabled?: boolean; t: (key: string) => string };
type Branding = { lightLogoId: string | null; darkLogoId: string | null; faviconId: string | null; appleTouchIconId: string | null };
type Settings = Branding & { revision: number };
type Edit = { departmentId: string; saved: Settings; draft: Settings };

const api = "/api/modules/website-pages/site-branding";
const couldNotLoad = "Could not load website branding settings.";
const couldNotSave = "Could not save website branding settings.";
const slots = [
  { key: "lightLogoId", label: "Light mode logo", style: "light" },
  { key: "darkLogoId", label: "Dark mode logo", style: "dark" },
  { key: "faviconId", label: "Browser tab icon", style: "icon" },
  { key: "appleTouchIconId", label: "Apple touch icon", style: "icon" },
] as const;

async function requestBranding(departmentId: string, signal: AbortSignal, mutation?: { csrfToken: string; draft: Settings }) {
  const { revision, ...fields } = mutation?.draft ?? { revision: 0 };
  const response = await fetch(api, {
    signal,
    cache: "no-store",
    headers: {
      "x-department-id": departmentId,
      ...(mutation && { "x-csrf-token": mutation.csrfToken, "content-type": "application/json" }),
    },
    ...(mutation && { method: "PUT", body: JSON.stringify({ ...fields, expectedRevision: revision }) }),
  });
  const data = await response.json().catch(() => null) as (Settings & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? (mutation ? couldNotSave : couldNotLoad));
  return data;
}

export function WebsiteSiteBranding({ refresh = 0, publicEnabled, t, ...scope }: Props) {
  const { departmentId, csrfToken } = scope;
  const instance = useId();
  const [started, setStarted] = useState(false);
  const [openedSlot, setOpenedSlot] = useState<keyof Branding | null>(null);
  const [reload, setReload] = useState(0);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setEdit(null); setError(""); setSaved(false); setBusy(false); setOpenedSlot(null);
    void requestBranding(departmentId, controller.signal).then(result => {
      if (!controller.signal.aborted) setEdit({ departmentId, saved: result, draft: result });
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : couldNotLoad);
    });
    return () => controller.abort();
  }, [departmentId, reload, started]);

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [departmentId]);

  function setImage(key: keyof Branding, imageId: string | null) {
    setSaved(false);
    setOpenedSlot(null);
    setEdit(current => current?.departmentId === departmentId
      ? { ...current, draft: { ...current.draft, [key]: imageId } } : current);
  }

  const current = edit?.departmentId === departmentId ? edit : null;
  const changed = current !== null && slots.some(({ key }) => current.saved[key] !== current.draft[key]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || !changed || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaved(false); setError(""); setBusy(true);
    try {
      const result = await requestBranding(departmentId, controller.signal, { csrfToken, draft: current.draft });
      if (!controller.signal.aborted) { setEdit({ departmentId, saved: result, draft: result }); setSaved(true); }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : couldNotSave);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <details className="module-card website-branding-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
    else setOpenedSlot(null);
  }}>
    <summary>{t("Website branding")}</summary>
    {started && !current && !error && <p role="status">{t("Loading website branding…")}</p>}
    {error && <p role="alert">{t(error)} <button type="button" onClick={() => setReload(value => value + 1)}>{t("Reload branding settings")}</button></p>}
    {saved && <p role="status">{t("Website branding saved.")}</p>}
    {current && <form onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="website-branding-slots">
          {slots.map(({ key, label, style }) => {
            const selected = current.draft[key];
            const pickerId = instance + "-" + key;
            const pickerOpen = openedSlot === key;
            return <fieldset className="website-branding-slot" key={key}>
              <legend>{t(label)}</legend>
              {selected && <div className="website-branding-preview" data-branding-style={style}>
                <WebsitePageImageBlockPreview block={{ type: "image", label: "", imageId: selected }} scope={scope} t={t} refresh={refresh} />
              </div>}
              <div className="website-page-actions">
                <button type="button" aria-expanded={pickerOpen} aria-controls={pickerId}
                  onClick={() => setOpenedSlot(pickerOpen ? null : key)}>{t(selected ? "Replace image" : "Choose image")}</button>
                {selected && <button type="button" onClick={() => setImage(key, null)}>{t("Clear image")}</button>}
              </div>
              <div id={pickerId}>
                {pickerOpen && <WebsitePageImageBlockFields block={{ type: "image", label: "", imageId: "" }} scope={scope}
                  t={t} refresh={refresh} onChange={block => {
                    if (block.type === "image") setImage(key, block.imageId);
                  }} />}
              </div>
            </fieldset>;
          })}
        </div>
        <div className="website-page-actions">
          <button type="submit" disabled={!changed}>{t("Save website branding")}</button>
          <span>{t(publicEnabled ? "Changes apply to the public website when saved." : "Changes apply when the public website is enabled.")}</span>
        </div>
      </fieldset>
    </form>}
  </details>;
}
