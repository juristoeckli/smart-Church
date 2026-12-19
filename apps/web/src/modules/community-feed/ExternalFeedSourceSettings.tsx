import { useEffect, useRef, useState, type FormEvent } from "react";

type Props = { departmentId: string; csrfToken: string; groupId: string; t: (text: string) => string };
type SourceSettings = { enabled: boolean; canEdit: boolean };

async function readSettings(response: Response): Promise<SourceSettings> {
  const result = await response.json().catch(() => null) as Partial<SourceSettings> & { error?: string } | null;
  if (!response.ok || typeof result?.enabled !== "boolean" || typeof result.canEdit !== "boolean") {
    throw new Error(result?.error ?? "Could not load external subscription settings.");
  }
  return { enabled: result.enabled, canEdit: result.canEdit };
}

function LocationExternalFeedSourceSettings({ departmentId, csrfToken, groupId, t }: Props) {
  const [settings, setSettings] = useState<SourceSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const currentRequest = useRef<AbortController | null>(null);
  const path = "/api/modules/community-feed/groups/" + encodeURIComponent(groupId) + "/external-subscriptions";

  useEffect(() => {
    const controller = new AbortController();
    currentRequest.current = controller;
    void fetch(path, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(readSettings).then(result => {
      if (!controller.signal.aborted) {
        setSettings(result);
        setEnabled(result.enabled);
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load external subscription settings.");
    });
    return () => controller.abort();
  }, [path, departmentId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = currentRequest.current;
    if (!controller || controller.signal.aborted || !settings?.canEdit || settings.enabled === enabled || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await readSettings(await fetch(path, {
        method: "PUT", cache: "no-store", signal: controller.signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ enabled }),
      }));
      if (!controller.signal.aborted) {
        setSettings(result);
        setEnabled(result.enabled);
        setSaved(true);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save external subscription settings.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="community-notification-preference-group" aria-label={t("External subscription settings")} aria-busy={busy}>
    <h4>{t("External subscriptions")}</h4>
    {!settings && !error && <p role="status">{t("Loading external subscription settings…")}</p>}
    {settings && <form className="community-post-edit-form" onSubmit={event => void save(event)}>
      <label><span>
        <input type="checkbox" checked={enabled} disabled={busy || !settings.canEdit}
          onChange={event => { setEnabled(event.target.checked); setSaved(false); }} />{" "}
        {t("Let other Smart Church sites follow this group")}
      </span></label>
      <p>{t("Only eligible public posts appear on sites that follow this group.")}</p>
      {settings.canEdit && <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={busy || enabled === settings.enabled}>
          {t(busy ? "Saving…" : "Save external subscription settings")}
        </button>
      </div>}
    </form>}
    {error && <p role="alert">{t(error)}</p>}
    {saved && <p role="status">{t("External subscription settings saved.")}</p>}
  </section>;
}

export function ExternalFeedSourceSettings(props: Props) {
  return <LocationExternalFeedSourceSettings key={props.departmentId + "/" + props.groupId} {...props} />;
}
