import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import {
  websiteAppearanceColorKeys, websiteAppearanceColors, websiteAppearanceFonts, websiteAppearancePalettes,
  type WebsiteAppearanceColorKey, type WebsiteSiteAppearance,
} from "@smart-church/contracts";
import "./website-site-appearance.css";

type Translate = (value: string) => string;
type Settings = WebsiteSiteAppearance & { revision: number };
type Props = { departmentId: string; csrfToken: string; publicEnabled?: boolean; t: Translate; onChanged?: () => void };
type Edit = { saved: Settings; draft: Settings };

const api = "/api/modules/website-pages/site-appearance";
const colorLabels: Record<WebsiteAppearanceColorKey, string> = {
  canvas: "Page background", panel: "Card background", ink: "Text colour", line: "Border colour",
  accent: "Link colour", muted: "Secondary text colour",
};
const themes = { default: "Standard", modern: "Modern", classic: "Classic" } as const;
const typography = { default: "Mixed typography", sans: "Sans serif", serif: "Serif" } as const;
const palettes = { default: "Sage", ocean: "Ocean", plum: "Plum", custom: "Custom colours" } as const;
const modes = ["light", "dark"] as const;
const modeLabels = { light: "Light colours", dark: "Dark colours" };
const couldNotLoad = "Could not load website design settings.";
const couldNotSave = "Could not save website design settings.";

async function requestDesign(departmentId: string, signal: AbortSignal, mutation?: { csrfToken: string; draft: Settings }) {
  const edit = mutation?.draft;
  const fields = edit ? { ...edit, expectedRevision: edit.revision, revision: undefined } : null;
  const response = await fetch(api, {
    signal, cache: "no-store", headers: { "x-department-id": departmentId,
      ...(mutation && { "x-csrf-token": mutation.csrfToken, "content-type": "application/json" }),
    },
    ...(mutation && { method: "PUT", body: JSON.stringify(fields) }),
  });
  const data = await response.json().catch(() => null) as (Settings & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? (mutation ? couldNotSave : couldNotLoad));
  return data;
}

export function WebsiteSiteAppearance({ departmentId, csrfToken, publicEnabled, t, onChanged }: Props) {
  const [started, setStarted] = useState(false);
  const [reload, setReload] = useState(0);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [preview, setPreview] = useState<"light" | "dark">("light");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setEdit(null); setError(""); setSaved(false); setBusy(false);
    void requestDesign(departmentId, controller.signal).then(result => {
      if (!controller.signal.aborted) setEdit({ saved: result, draft: result });
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : couldNotLoad);
    });
    return () => controller.abort();
  }, [departmentId, reload, started]);

  useEffect(() => () => pending.current?.abort(), [departmentId]);

  function update(fields: Partial<WebsiteSiteAppearance>) {
    setSaved(false);
    setEdit(current => current ? { ...current, draft: { ...current.draft, ...fields } } : current);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaved(false); setError(""); setBusy(true);
    try {
      const result = await requestDesign(departmentId, controller.signal, { csrfToken, draft: edit.draft });
      if (!controller.signal.aborted) { setEdit({ saved: result, draft: result }); setSaved(true); onChanged?.(); }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : couldNotSave);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const draft = edit?.draft;
  const colors = draft && websiteAppearanceColors(draft);
  const color = colors?.[preview];
  const fonts = draft && websiteAppearanceFonts(draft.typography);
  const previewStyle = color && fonts ? ({
    "--design-canvas": color.canvas, "--design-panel": color.panel, "--design-ink": color.ink,
    "--design-line": color.line, "--design-accent": color.accent, "--design-muted": color.muted,
    "--design-body-font": fonts.body, "--design-heading-font": fonts.heading,
  } as CSSProperties) : undefined;

  return <details className="module-card website-design-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{t("Website design")}</summary>
    {started && !edit && !error && <p role="status">{t("Loading website design…")}</p>}
    {error && <p role="alert">{t(error)} <button type="button" onClick={() => setReload(value => value + 1)}>{t("Reload design settings")}</button></p>}
    {saved && <p role="status">{t("Website design saved.")}</p>}
    {draft && <form onSubmit={save}>
      <fieldset disabled={busy}>
        <label>{t("Website theme")}
          <select value={draft.theme} onChange={event => update({ theme: event.target.value as Settings["theme"] })}>
            {Object.entries(themes).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
        </label>
        <label>{t("Website typography")}
          <select value={draft.typography} onChange={event => update({ typography: event.target.value as Settings["typography"] })}>
            {Object.entries(typography).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
        </label>
        <label>{t("Website colour palette")}
          <select value={draft.palette} onChange={event => {
            const palette = event.target.value as Settings["palette"];
            const custom = palette === "custom" ? websiteAppearanceColors(draft) : null;
            update({ palette, custom });
          }}>
            {Object.entries(palettes).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
        </label>
        {draft.custom && modes.map(mode => <fieldset key={mode} className="website-design-colors">
          <legend>{t(modeLabels[mode])}</legend>
          {websiteAppearanceColorKeys.map(key => <label key={key}>{t(colorLabels[key])}
            <input type="color" value={draft.custom![mode][key]} onChange={event => {
              const custom = draft.custom ?? websiteAppearancePalettes.default;
              update({ custom: { ...custom, [mode]: { ...custom[mode], [key]: event.target.value } } });
            }} />
          </label>)}
        </fieldset>)}
        <div className="website-page-actions">
          <button type="submit" disabled={JSON.stringify(edit.saved) === JSON.stringify(draft)}>{t("Save website design")}</button>
          <span>{t(publicEnabled ? "Changes apply to the public website when saved." : "Changes apply when the public website is enabled.")}</span>
        </div>
      </fieldset>
    </form>}
    {draft && <section aria-label={t("Design preview")}>
      <label>{t("Preview colour mode")}
        <select value={preview} onChange={event => setPreview(event.target.value === "dark" ? "dark" : "light")}>
          <option value="light">{t("Light preview")}</option><option value="dark">{t("Dark preview")}</option>
        </select>
      </label>
      <div className="website-design-preview" data-theme={draft.theme} style={previewStyle}>
        <h3>{t("Website title")}</h3>
        <div><p>{t("Page content")}</p><span>{t("Link colour")}</span></div>
      </div>
    </section>}
  </details>;
}
