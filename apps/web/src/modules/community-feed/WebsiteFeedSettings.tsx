import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleSettingsContext } from "../../module-registry";
import "./community-feed-details.css";

type Scope = Pick<ModuleSettingsContext, "departmentId" | "csrfToken">;
type PublicGroup = { id: string; name: string };
type FeedValues = { label: string; maxPosts: number; groupIds: string[] };
type WebsiteFeed = FeedValues & { id: string; isEnabled: boolean; updatedAt: string };
type FeedList = { feeds: WebsiteFeed[]; groups: PublicGroup[] };
type SavedFeed = { feed: WebsiteFeed; embedUrl?: string };
type Editor = {
  existing?: WebsiteFeed;
  label: string;
  maxPosts: string;
  groups: "all" | "selected";
  groupIds: string[];
};
type Link = { feedId: string; code: string };
const route = "/api/modules/community-feed/website-feeds";
const maxGroups = 100;

function newEditor(feed?: WebsiteFeed): Editor {
  return {
    existing: feed, label: feed?.label ?? "", maxPosts: String(feed?.maxPosts ?? 10),
    groups: feed?.groupIds.length ? "selected" : "all", groupIds: [...(feed?.groupIds ?? [])],
  };
}

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  const result = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok || !result) throw new Error(result?.error || fallback);
  return result as T;
}

function escapeAttribute(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function embedSnippet(embedUrl: string, label: string) {
  const url = new URL(embedUrl, window.location.origin);
  if (url.origin !== window.location.origin || url.search || url.hash || !/^\/api\/public\/community-feed\/embed\/[A-Za-z0-9_-]+$/.test(url.pathname)) {
    throw new Error("The new embed link is unavailable. Generate a new link to try again.");
  }
  return `<iframe src="${escapeAttribute(url.href)}" title="${escapeAttribute(label)}" width="100%" height="500" loading="lazy" sandbox referrerpolicy="no-referrer"></iframe>`;
}

function WebsiteFeedEditor({ editor, groups, busy, onEdit, onCancel, onSave }: {
  editor: Editor;
  groups: PublicGroup[];
  busy: boolean;
  onEdit: (editor: Editor) => void;
  onCancel: () => void;
  onSave: (values: FeedValues) => void;
}) {
  const publicIds = new Set(groups.map(group => group.id));
  const unavailableCount = editor.groupIds.filter(id => !publicIds.has(id)).length;
  const maxPosts = Number(editor.maxPosts);
  const groupIds = editor.groups === "all" ? [] : editor.groupIds;
  const valid = editor.label.trim() && Number.isInteger(maxPosts) && maxPosts >= 1 && maxPosts <= 50
    && (editor.groups === "all" || (groupIds.length > 0 && groupIds.length <= maxGroups));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && valid) onSave({ label: editor.label.trim(), maxPosts, groupIds });
  }

  return <form className="community-post-edit-form" onSubmit={submit}>
    <h4>{editor.existing ? "Edit website feed" : "New website feed"}</h4>
    <label>Feed label
      <input required maxLength={120} value={editor.label} disabled={busy}
        onChange={event => onEdit({ ...editor, label: event.target.value })} />
    </label>
    <label>Maximum posts
      <input type="number" min={1} max={50} step={1} required value={editor.maxPosts} disabled={busy}
        onChange={event => onEdit({ ...editor, maxPosts: event.target.value })} />
    </label>
    <fieldset disabled={busy}>
      <legend>Groups to include</legend>
      <label><span>
        <input type="radio" name="website-feed-groups" checked={editor.groups === "all"}
          onChange={() => onEdit({ ...editor, groups: "all" })} /> All currently public groups
      </span></label>
      <label><span>
        <input type="radio" name="website-feed-groups" checked={editor.groups === "selected"}
          onChange={() => onEdit({ ...editor, groups: "selected" })} /> Selected public groups
      </span></label>
      {editor.groups === "selected" && <>
        {unavailableCount > 0 && <p>
          {unavailableCount} unavailable {unavailableCount === 1 ? "group stays" : "groups stay"} selected. Posts can appear again when the {unavailableCount === 1 ? "group becomes" : "groups become"} public.{" "}
          <button type="button" className="button button-secondary"
            onClick={() => onEdit({ ...editor, groupIds: editor.groupIds.filter(id => publicIds.has(id)) })}>
            Remove unavailable groups
          </button>
        </p>}
        {groups.length ? groups.map(group => {
          const checked = editor.groupIds.includes(group.id);
          return <label key={group.id}><span>
            <input type="checkbox" checked={checked} disabled={!checked && editor.groupIds.length >= maxGroups}
              onChange={event => onEdit({
                ...editor,
                groupIds: event.target.checked ? [...editor.groupIds, group.id] : editor.groupIds.filter(id => id !== group.id),
              })} /> {group.name}
          </span></label>;
        }) : <p>There are no public groups available to select.</p>}
        {!editor.groupIds.length && <p>Select a public group or choose All currently public groups.</p>}
        {editor.groupIds.length >= maxGroups && <p role="status">You can select up to 100 groups.</p>}
      </>}
    </fieldset>
    <div className="form-actions">
      <button type="submit" className="button button-primary" disabled={busy || !valid}>
        {busy ? "Saving…" : editor.existing ? "Save website feed" : "Create website feed"}
      </button>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

function LocationWebsiteFeedSettings({ departmentId, csrfToken }: Scope) {
  const [data, setData] = useState<FeedList | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const scope = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const codeField = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    setLoading(true);
    setError("");
    void fetch(route, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(response => readResponse<FeedList>(response, "Could not load website feeds."))
      .then(result => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result.feeds) || !Array.isArray(result.groups)) throw new Error("Could not load website feeds.");
        setData(result);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load website feeds.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [departmentId, reload]);

  async function save(path: string, method: "POST" | "PUT", body: object, operation: "create" | "edit" | "rotate" | "revoke") {
    const controller = scope.current;
    if (!controller || controller.signal.aborted || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await readResponse<SavedFeed>(await fetch(path, {
        method, cache: "no-store", signal: controller.signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify(body),
      }), "Could not save the website feed.");
      if (controller.signal.aborted) return;
      const feed = result.feed;
      setData(previous => previous && {
        ...previous, feeds: previous.feeds.some(item => item.id === feed.id)
          ? previous.feeds.map(item => item.id === feed.id ? feed : item)
          : [...previous.feeds, feed],
      });
      setEditor(null);
      if (operation === "create" || operation === "rotate") {
        setLink(null);
        if (!result.embedUrl) throw new Error("The new embed link is unavailable. Generate a new link to try again.");
        setLink({ feedId: feed.id, code: embedSnippet(result.embedUrl, feed.label) });
      } else if (operation === "revoke") {
        setLink(current => current?.feedId === feed.id ? null : current);
        setNotice("Website feed link revoked.");
      } else {
        setNotice("Website feed settings saved.");
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save the website feed.");
    } finally {
      inFlight.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function edit(feed?: WebsiteFeed) {
    setEditor(newEditor(feed));
    setError("");
    setNotice("");
  }

  function changeLink(feed: WebsiteFeed, operation: "rotate" | "revoke") {
    const prompt = operation === "revoke" ? "Revoke this link? The website embed will stop working."
      : "Replace this link? Update any websites that use the old embed code.";
    if (feed.isEnabled && !window.confirm(prompt)) return;
    void save(`${route}/${encodeURIComponent(feed.id)}/${operation}`, "POST", { expectedUpdatedAt: feed.updatedAt }, operation);
  }

  async function copyLink(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice("Embed code copied.");
    } catch {
      codeField.current?.focus();
      codeField.current?.select();
      setNotice("Embed code selected. Copy it using your keyboard.");
    }
  }

  const publicNames = new Map(data?.groups.map(group => [group.id, group.name]));
  return <section className="community-feed-edit-settings" aria-label="Website feeds" aria-busy={loading || busy}>
    <h3>Website feeds</h3>
    <p>Embed public group posts on a website using an iframe.</p>
    {loading && <p role="status">Loading website feeds…</p>}
    {error && <p role="alert">{error}</p>}
    {error && <button className="button button-secondary" type="button" disabled={loading || busy}
      onClick={() => { setEditor(null); setLink(null); setNotice(""); setReload(value => value + 1); }}>
      Reload website feeds
    </button>}
    {link && <div className="community-post-edit-form">
      <label>Website embed code
        <textarea rows={3} ref={codeField} value={link.code} readOnly onFocus={event => event.target.select()} />
      </label>
      <p>Copy this code now. To get another code later, replace the link and update the website.</p>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => void copyLink(link.code)}>Copy embed code</button>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {data && <>
      {editor ? <WebsiteFeedEditor editor={editor} groups={data.groups} busy={busy || loading}
        onEdit={setEditor} onCancel={() => setEditor(null)}
        onSave={values => {
          if (editor.existing) {
            void save(route + "/" + encodeURIComponent(editor.existing.id), "PUT",
              { ...values, expectedUpdatedAt: editor.existing.updatedAt }, "edit");
          } else {
            void save(route, "POST", values, "create");
          }
        }} /> :
        <button className="button button-primary" type="button" disabled={busy || loading} onClick={() => edit()}>Create website feed</button>}
      {data.feeds.length ? <ul className="community-upcoming-list">
        {data.feeds.map(feed => {
          const visibleNames = feed.groupIds.flatMap(id => publicNames.get(id) ?? []);
          const unavailable = feed.groupIds.length - visibleNames.length;
          const groupSummary = feed.groupIds.length ? [...visibleNames, ...(unavailable ? [`${unavailable} unavailable`] : [])].join(", ")
            : "All currently public groups";
          return <li key={feed.id} className="community-upcoming-item">
            <div>
              <strong>{feed.label}</strong>
              <p>{feed.isEnabled ? "Active" : "Revoked"} · Up to {feed.maxPosts} {feed.maxPosts === 1 ? "post" : "posts"}</p>
              <p>{groupSummary}</p>
            </div>
            <div className="form-actions">
              <button className="button button-secondary" type="button" disabled={busy || loading}
                aria-label={`Edit website feed: ${feed.label}`} onClick={() => edit(feed)}>Edit</button>
              <button className="button button-secondary" type="button" disabled={busy || loading}
                aria-label={`${feed.isEnabled ? "Replace embed link" : "Generate a new embed link"}: ${feed.label}`}
                onClick={() => changeLink(feed, "rotate")}>{feed.isEnabled ? "Replace link" : "Generate new link"}</button>
              {feed.isEnabled && <button className="button button-secondary" type="button" disabled={busy || loading}
                aria-label={`Revoke embed link: ${feed.label}`} onClick={() => changeLink(feed, "revoke")}>Revoke link</button>}
            </div>
          </li>;
        })}
      </ul> : <p>No website feeds are configured.</p>}
    </>}
  </section>;
}

export function WebsiteFeedSettings(props: Scope) {
  return <LocationWebsiteFeedSettings key={props.departmentId} {...props} />;
}
