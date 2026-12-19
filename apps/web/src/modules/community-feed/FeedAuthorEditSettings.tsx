import { useEffect, useState, type FormEvent } from "react";
import { translateModuleText, type ModuleSettingsContext } from "../../module-registry";
import { translationsForModule } from "../translations";
import { WebsiteFeedSettings } from "./WebsiteFeedSettings";
import { WebsitePostImportSettings } from "./WebsitePostImportSettings";
import { WebsiteNewsSettings } from "./WebsiteNewsSettings";
import { WebsiteNewsTagSettings } from "./WebsiteNewsTagSettings";
import { WebsiteManualNews } from "./WebsiteManualNews";
import { FeedDiscoverySettings } from "./FeedDiscoverySettings";
import "./community-feed-details.css";

type EditSettings = { authorEditWindowMinutes: 10 | null };
const settingsPath = "/api/modules/community-feed/edit-settings";

async function readSettings(response: Response): Promise<EditSettings> {
  const result = await response.json() as Partial<EditSettings> & { error?: string };
  if (!response.ok || (result.authorEditWindowMinutes !== null && result.authorEditWindowMinutes !== 10)) {
    throw new Error(result.error ?? "Could not load the post editing settings.");
  }
  return { authorEditWindowMinutes: result.authorEditWindowMinutes };
}

function LocationFeedAuthorEditSettings({ departmentId, csrfToken }: Pick<ModuleSettingsContext, "departmentId" | "csrfToken">) {
  const [settings, setSettings] = useState<EditSettings | null>(null);
  const [draft, setDraft] = useState<EditSettings["authorEditWindowMinutes"]>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(settingsPath, {
      headers: { "x-department-id": departmentId },
      signal: controller.signal,
      cache: "no-store",
    }).then(readSettings).then(result => {
      if (controller.signal.aborted) return;
      setSettings(result);
      setDraft(result.authorEditWindowMinutes);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load the post editing settings.");
    });
    return () => controller.abort();
  }, [departmentId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy || settings.authorEditWindowMinutes === draft) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await readSettings(await fetch(settingsPath, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ authorEditWindowMinutes: draft }),
      }));
      setSettings(result);
      setDraft(result.authorEditWindowMinutes);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the post editing settings.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="community-feed-edit-settings" aria-labelledby="community-post-edit-settings-heading">
    <h3 id="community-post-edit-settings-heading">Editing posts</h3>
    {!settings && !error && <p role="status">Loading post editing settings…</p>}
    {settings && <form className="community-post-edit-form" onSubmit={event => void save(event)}>
      <label>Author edit window
        <select value={draft ?? ""} disabled={busy} onChange={event => {
          setDraft(event.target.value === "10" ? 10 : null);
          setSaved(false);
        }}>
          <option value="">Unlimited</option>
          <option value="10">10 minutes after publication</option>
        </select>
      </label>
      <p>Scheduled posts can be edited before publication. Site administrators can still manage published posts.</p>
      <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={busy || settings.authorEditWindowMinutes === draft}>
          {busy ? "Saving…" : "Save editing settings"}
        </button>
      </div>
    </form>}
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">Post editing settings saved.</p>}
  </section>;
}

export function FeedAuthorEditSettings({ departmentId, csrfToken, language }: ModuleSettingsContext) {
  const [sourceGeneration, setSourceGeneration] = useState(0);
  const [importGeneration, setImportGeneration] = useState(0);
  const t = (message: string) => translateModuleText(message, translationsForModule("community-feed"), language);
  return <>
    <LocationFeedAuthorEditSettings key={"editing:" + departmentId} departmentId={departmentId} csrfToken={csrfToken} />
    <FeedDiscoverySettings key={"discovery:" + departmentId} departmentId={departmentId} csrfToken={csrfToken} />
    <WebsiteFeedSettings key={"website:" + departmentId} departmentId={departmentId} csrfToken={csrfToken} />
    <WebsitePostImportSettings key={"website-import:" + departmentId} departmentId={departmentId} csrfToken={csrfToken} t={t}
      onPublicationChange={() => setSourceGeneration(current => current + 1)} />
    <WebsiteNewsSettings key={"website-news:" + departmentId} departmentId={departmentId} csrfToken={csrfToken} t={t}
      sourceGeneration={sourceGeneration} onImportChange={() => setImportGeneration(current => current + 1)} />
    <WebsiteNewsTagSettings key={"website-news-tags:" + departmentId} departmentId={departmentId} csrfToken={csrfToken} t={t}
      importGeneration={sourceGeneration + importGeneration} />
    <WebsiteManualNews departmentId={departmentId} csrfToken={csrfToken} t={t} />
  </>;
}
