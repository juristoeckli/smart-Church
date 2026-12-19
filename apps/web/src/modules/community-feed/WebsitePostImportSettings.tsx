import { useEffect, useRef, useState, type FormEvent } from "react";
import "./community-feed-details.css";

type Props = { departmentId: string; csrfToken: string; t: (message: string) => string; onPublicationChange?: () => void };
type Group = { id: string; name: string };
type Settings = {
  publicationId: string | null;
  revision: number;
  groupIds: string[];
  groups: Group[];
  enabled: boolean;
};
type CredentialResult = Settings & { token: string };
type Post = { id: string; groupId: string; groupName: string; title: string; body: string; publishedAt: string };
type Preview = { schemaVersion: 1; publicationId: string; revision: number; complete: boolean; posts: Post[] };
type Operation = "save" | "issue" | "revoke" | "preview";

const route = "/api/modules/community-feed/website-import";
const publicRoute = "/api/public/community-feed/website-import";
const groupLimit = 100;
const postPageSize = 10;

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) throw new Error(fallback);
  try {
    return await response.json() as T;
  } catch {
    throw new Error(fallback);
  }
}

function LocationWebsitePostImportSettings({ departmentId, csrfToken, t, onPublicationChange }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [groupChoice, setGroupChoice] = useState("");
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestScope = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const credentialField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const fallback = "Could not load website post import settings.";
    requestScope.current = controller;
    setLoading(true);
    setError("");

    void fetch(`${route}/settings`, {
      headers: { "x-department-id": departmentId },
      cache: "no-store",
      signal: controller.signal,
    }).then(response => readResponse<Settings>(response, fallback))
      .then(data => {
        if (controller.signal.aborted) return;
        setSettings(data);
        setGroupIds(data.groupIds);
        setGroupChoice("");
        setConflict(false);
      })
      .catch(() => { if (!controller.signal.aborted) setError(fallback); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, reload]);

  const dirty = Boolean(settings && (
    settings.groupIds.length !== groupIds.length || groupIds.some(id => !settings.groupIds.includes(id))
  ));
  const busy = loading || operation !== null;
  const groupNames = new Map(settings?.groups.map(group => [group.id, group.name]));
  const available = settings?.groups.filter(group => !groupIds.includes(group.id)) ?? [];
  const selectable = groupIds.length < groupLimit && available.some(group => group.id === groupChoice);

  function markConflict() {
    setConflict(true);
    setToken("");
    setPreview(null);
    setError("Website post import settings changed elsewhere. Reload saved settings to continue.");
  }

  async function run(action: Operation) {
    const controller = requestScope.current;
    if (!settings || busy || conflict || pending.current || !controller || controller.signal.aborted) return;
    pending.current = true;
    setOperation(action);
    setError("");
    setNotice("");
    setPreview(null);
    if (action === "issue" || action === "revoke") setToken("");
    const headers = { "x-department-id": departmentId };
    const request = { cache: "no-store" as const, signal: controller.signal };
    const fallback = {
      save: "Could not save approved groups.",
      issue: "Could not generate a website import credential.",
      revoke: "Could not revoke the website import credential.",
      preview: "Could not load the website post preview.",
    }[action];

    try {
      if (action === "preview") {
        const response = await fetch(`${route}/preview`, { ...request, headers });
        if (controller.signal.aborted) return;
        if (response.status === 409) {
          markConflict();
          return;
        }
        const data = await readResponse<Preview>(response, fallback);
        if (controller.signal.aborted) return;
        if (data.revision !== settings.revision || data.publicationId !== settings.publicationId) {
          markConflict();
          return;
        }
        setPreview(data);
        setPage(0);
        return;
      }

      const body = action === "save" ? { expectedRevision: settings.revision, groupIds }
        : { expectedRevision: settings.revision };
      const response = await fetch(`${route}/${action === "save" ? "settings" : "credential"}`, {
        ...request,
        method: { save: "PUT", issue: "POST", revoke: "DELETE" }[action],
        headers: { ...headers, "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify(body),
      });
      if (controller.signal.aborted) return;
      if (response.status === 409) {
        markConflict();
        return;
      }
      const data = await readResponse<Settings | CredentialResult>(response, fallback);
      if (controller.signal.aborted) return;
      const saved = {
        publicationId: data.publicationId,
        revision: data.revision,
        groupIds: data.groupIds,
        groups: data.groups,
        enabled: data.enabled,
      };
      setSettings(saved);
      if (saved.revision !== settings.revision) onPublicationChange?.();
      if (action === "save") {
        setGroupIds(saved.groupIds);
        setGroupChoice("");
      }
      if (action === "issue") {
        if (!("token" in data) || !data.token) {
          setError("The credential was not returned. Replace it to generate a new credential.");
          return;
        }
        setToken(data.token);
        setNotice("Website import credential generated.");
      } else {
        setNotice(action === "save" ? "Approved groups saved." : "Website import credential revoked.");
      }
    } catch {
      if (!controller.signal.aborted) setError(fallback);
    } finally {
      pending.current = false;
      if (!controller.signal.aborted) setOperation(null);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty) void run("save");
  }

  async function copyCredential() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      if (credentialField.current?.value === token) setNotice("Website import credential copied.");
    } catch {
      if (credentialField.current?.value !== token) return;
      credentialField.current.focus();
      credentialField.current.select();
      setNotice("Credential selected. Copy it using your keyboard.");
    }
  }

  function reloadSettings() {
    setToken("");
    setPreview(null);
    setNotice("");
    setReload(value => value + 1);
  }

  return <section className="community-feed-edit-settings" aria-label={t("Website post import")} aria-busy={busy}>
    <h3>{t("Website post import")}</h3>
    <p>{t("Approve public groups whose posts can be imported by your church website.")}</p>
    {loading && <p role="status">{t("Loading website post import settings…")}</p>}
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {(conflict || (!settings && error)) && <button className="button button-secondary" type="button"
      disabled={busy} onClick={reloadSettings}>{t("Reload saved website post import settings")}</button>}
    {settings && <>
      <form className="community-post-edit-form" onSubmit={save}>
        <fieldset disabled={busy || conflict}>
          <legend>{t("Approved groups")}</legend>
          {groupIds.length ? <ul className="community-upcoming-list">
            {groupIds.map(id => {
              const name = groupNames.get(id) ?? t("Unavailable group");
              return <li className="community-upcoming-item" key={id}>
                <strong>{name}</strong>
                <button className="button button-secondary" type="button" aria-label={`${t("Remove approval for")} ${name}`}
                  onClick={() => { setGroupIds(current => current.filter(groupId => groupId !== id)); setNotice(""); }}>
                  {t("Remove approval")}
                </button>
              </li>;
            })}
          </ul> : <p>{t("No groups are approved.")}</p>}
          <label>{t("Group to approve")}
            <select value={groupChoice} disabled={groupIds.length >= groupLimit || !available.length}
              onChange={event => setGroupChoice(event.target.value)}>
              <option value="">{t(available.length ? "Choose a public group" : "No other public groups available")}</option>
              {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button className="button button-secondary" type="button" disabled={!selectable} onClick={() => {
            setGroupIds(current => [...current, groupChoice]);
            setGroupChoice("");
            setNotice("");
          }}>{t("Add group approval")}</button>
          {groupIds.length >= groupLimit && <p>{t("You can approve up to 100 groups.")}</p>}
        </fieldset>
        <div className="form-actions">
          <button className="button button-primary" type="submit" disabled={busy || conflict || !dirty}>
            {t(operation === "save" ? "Saving…" : "Save approved groups")}
          </button>
          <button className="button button-secondary" type="button" disabled={busy || conflict || dirty || !settings.publicationId}
            onClick={() => void run("preview")}>{t(operation === "preview" ? "Loading preview…" : "Preview website posts")}</button>
        </div>
      </form>
      {preview && !dirty && <section aria-label={t("Website post preview")}>
        <h4>{t("Website post preview")}</h4>
        {!preview.complete && <p role="status">{t("The preview shows part of the available collection.")}</p>}
        {preview.posts.length ? <ul className="community-upcoming-list">
          {preview.posts.slice(page * postPageSize, (page + 1) * postPageSize).map(post => <li
            className="community-upcoming-item" key={post.id}>
            <details>
              <summary><strong>{post.title || t("Untitled post")}</strong> · {post.groupName}</summary>
              <p>{post.body}</p>
              <time dateTime={post.publishedAt}>{new Date(post.publishedAt).toLocaleString()}</time>
            </details>
          </li>)}
        </ul> : <p>{t("No posts are currently eligible for website import.")}</p>}
        {preview.posts.length > postPageSize && <div className="form-actions">
          <button className="button button-secondary" type="button" disabled={page === 0}
            onClick={() => setPage(current => current - 1)}>{t("Previous preview page")}</button>
          <button className="button button-secondary" type="button" disabled={(page + 1) * postPageSize >= preview.posts.length}
            onClick={() => setPage(current => current + 1)}>{t("Next preview page")}</button>
        </div>}
      </section>}
      <section aria-label={t("Website import credential")}>
        <h4>{t("Website import credential")}</h4>
        <p>{t(settings.enabled ? "A credential is active." : "No active credential.")}</p>
        <p>{t("Configure the destination website to import from")} <code>{publicRoute}</code> {t("and send the credential using")}
          {" "}<code>Authorization: Bearer &lt;credential&gt;</code>.</p>
        <div className="form-actions">
          <button className="button button-secondary" type="button" disabled={busy || conflict || dirty} onClick={() => {
            if (!settings.enabled || window.confirm(t("Replace the credential? The website must start using the new credential."))) {
              void run("issue");
            }
          }}>{t(settings.enabled ? "Replace website import credential" : "Generate website import credential")}</button>
          {settings.enabled && <button className="button button-secondary" type="button" disabled={busy || conflict}
            onClick={() => {
              if (window.confirm(t("Revoke the credential? The website will lose access to the import."))) void run("revoke");
            }}>{t("Revoke website import credential")}</button>}
        </div>
        {token && <div className="community-post-edit-form">
          <label>{t("New website import credential")}
            <input ref={credentialField} value={token} readOnly autoComplete="off" spellCheck={false}
              onFocus={event => event.target.select()} />
          </label>
          <p>{t("Copy this credential now. After you close this panel, you can replace it to get a new one.")}</p>
          <div className="form-actions">
            <button className="button button-secondary" type="button" onClick={() => void copyCredential()}>
              {t("Copy website import credential")}
            </button>
            <button className="button button-secondary" type="button" onClick={() => { setToken(""); setNotice(""); }}>
              {t("Hide website import credential")}
            </button>
          </div>
        </div>}
      </section>
    </>}
  </section>;
}

export function WebsitePostImportSettings(props: Props) {
  return <LocationWebsitePostImportSettings key={props.departmentId} {...props} />;
}
