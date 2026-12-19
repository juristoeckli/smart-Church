import { useEffect, useRef, useState, type FormEvent } from "react";
import { websiteShareChannels, type WebsiteShareChannel } from "@smart-church/contracts";
import type { ModuleContext } from "../../module-registry";
import "./website-site-sharing.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type SharingSettings = { revision: number; channels: WebsiteShareChannel[] };
type Mutation = { method: "PUT"; body: object };
type Translate = (message: string) => string;

const labels: Record<WebsiteShareChannel, string> = {
  "copy-link": "Copy a link",
  device: "Device sharing menu",
  email: "Share by email",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  telegram: "Telegram",
  linkedin: "LinkedIn",
  x: "X (Twitter)",
};

export function WebsiteSiteSharing({ scope, request, t }: {
  scope: Scope;
  request: <Result>(scope: Scope, path: string, signal: AbortSignal, mutation?: Mutation) => Promise<Result>;
  t: Translate;
}) {
  const { departmentId, csrfToken, language } = scope;
  const [started, setStarted] = useState(false);
  const [reload, setReload] = useState(0);
  const [saved, setSaved] = useState<SharingSettings | null>(null);
  const [channels, setChannels] = useState<WebsiteShareChannel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const dirty = Boolean(saved && JSON.stringify(saved.channels) !== JSON.stringify(channels));

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setSaved(null); setChannels([]); setError(""); setNotice("");
    void request<SharingSettings>({ departmentId, csrfToken, language }, "/site-sharing", controller.signal).then(settings => {
      if (!controller.signal.aborted) { setSaved(settings); setChannels(settings.channels); }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load website sharing settings.");
    });
    return () => controller.abort();
  }, [departmentId, started, reload, request]);

  useEffect(() => () => pending.current?.abort(), [departmentId]);

  function change(next: WebsiteShareChannel[]) {
    setChannels(next);
    setNotice("");
  }

  function toggle(channel: WebsiteShareChannel) {
    change(channels.includes(channel) ? channels.filter(value => value !== channel) : [...channels, channel]);
  }

  function move(position: number, offset: -1 | 1) {
    const next = [...channels];
    [next[position], next[position + offset]] = [next[position + offset]!, next[position]!];
    change(next);
  }

  function reloadSettings() {
    if (dirty && !window.confirm(t("Discard unsaved sharing changes?"))) return;
    setReload(value => value + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || !dirty || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(""); setNotice("");
    try {
      const settings = await request<SharingSettings>(scope, "/site-sharing", controller.signal, {
        method: "PUT", body: { expectedRevision: saved.revision, channels },
      });
      if (!controller.signal.aborted) {
        setSaved(settings); setChannels(settings.channels); setNotice("Website sharing settings saved.");
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save website sharing settings.");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <details className="module-card website-sharing-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{t("Website content sharing")}</summary>
    <p>{t("Choose how visitors can share published website events, groups and news. External services open only when visitors choose to share.")}</p>
    {started && !saved && !error && <p role="status">{t("Loading website sharing…")}</p>}
    {error && <p role="alert" className="module-error">{t(error)}{" "}
      <button type="button" disabled={busy} onClick={reloadSettings}>{t("Reload sharing settings")}</button>
    </p>}
    {notice && <p role="status">{t(notice)}</p>}
    {saved && <form onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>{t("Sharing methods")}</legend>
        <div className="website-sharing-options">
          {websiteShareChannels.map(channel => <label key={channel}>
            <input type="checkbox" checked={channels.includes(channel)} onChange={() => toggle(channel)} />
            {t(labels[channel])}
          </label>)}
        </div>
        <h3>{t("Display order")}</h3>
        {channels.length ? <ol className="website-sharing-order">{channels.map((channel, index) => <li key={channel}>
          <span>{t(labels[channel])}</span>
          <div className="website-sharing-order-controls">
            <button type="button" disabled={index === 0} aria-label={t(labels[channel]) + " – " + t("Move up")} onClick={() => move(index, -1)}>{t("Move up")}</button>
            <button type="button" disabled={index === channels.length - 1} aria-label={t(labels[channel]) + " – " + t("Move down")} onClick={() => move(index, 1)}>{t("Move down")}</button>
          </div>
        </li>)}</ol> : <p>{t("No sharing methods are enabled.")}</p>}
        <div className="website-page-actions">
          <button type="submit" className="button button-primary" disabled={!dirty}>{t("Save sharing settings")}</button>
          <button type="button" disabled={channels.length === 0} onClick={() => change([])}>{t("Clear all sharing methods")}</button>
          <button type="button" disabled={!dirty} onClick={() => { change(saved.channels); setError(""); }}>{t("Discard changes")}</button>
        </div>
      </fieldset>
    </form>}
  </details>;
}
