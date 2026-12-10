import { useEffect, useState } from "react";

export type PostAlertDefault = "none" | "members" | "audience";
type Preference = "inherit" | "notify" | "mute";
type AlertGroup = { id: string; name: string; postAlertDefault: PostAlertDefault | null; override: Preference };

const defaultLabel = {
  none: "No automatic alerts",
  members: "Alert group members",
  audience: "Alert everyone who can read the post",
};

export function GroupPostAlertPreferences({ departmentId, csrfToken, t }: {
  departmentId: string; csrfToken: string; t: (text: string) => string;
}) {
  const [open, setOpen] = useState(false);
  return <details className="community-notification-preferences" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("New post alerts by group")}</summary>
    {open && <GroupAlertList departmentId={departmentId} csrfToken={csrfToken} t={t} />}
  </details>;
}

function GroupAlertList({ departmentId, csrfToken, t }: {
  departmentId: string; csrfToken: string; t: (text: string) => string;
}) {
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<AlertGroup[]>([]);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setGroups([]);
    setLoading(true);
    setError("");
    const timeout = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch("/api/modules/community-feed/post-alert-groups?" + new URLSearchParams({ q: query.trim() }), {
            signal: controller.signal, headers: { "x-department-id": departmentId }, cache: "no-store",
          });
          if (!response.ok) throw new Error("Could not load group alert settings.");
          const result: { groups: AlertGroup[] } = await response.json();
          if (!Array.isArray(result.groups)) throw new Error("Could not load group alert settings.");
          if (!controller.signal.aborted) setGroups(result.groups);
        } catch {
          if (!controller.signal.aborted) setError("Could not load group alert settings.");
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      })();
    }, 200);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [departmentId, query]);

  async function save(group: AlertGroup, override: Preference) {
    setSaving(current => ({ ...current, [group.id]: true }));
    setError("");
    setFeedback("");
    try {
      const response = await fetch("/api/modules/community-feed/groups/" + group.id + "/post-alerts", {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ override }),
      });
      const result: { override?: Preference; error?: string } = await response.json();
      if (!response.ok || !result.override) throw new Error(result.error ?? "Could not save this alert setting.");
      const saved = result.override;
      setGroups(current => current.map(item => item.id === group.id ? { ...item, override: saved } : item));
      setFeedback("Group alert setting saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this alert setting.");
    } finally {
      setSaving(current => ({ ...current, [group.id]: false }));
    }
  }

  return <div className="community-notification-preference-group">
    <label>{t("Find a group")}
      <input type="search" value={query} maxLength={100} onChange={event => setQuery(event.target.value)} />
    </label>
    {error && <p role="alert">{t(error)}</p>}
    {feedback && <p role="status">{t(feedback)}</p>}
    {loading ? <p role="status">{t("Loading group alert settings…")}</p> : !groups.length && !error ? <p>{t("No matching groups.")}</p> : null}
    {groups.map(group => <label key={group.id} className="group-post-alert-setting">
      <span><span data-no-translate>{group.name}</span>
        {group.postAlertDefault && <small>{t(defaultLabel[group.postAlertDefault])}</small>}
      </span>
      <select value={group.override} disabled={saving[group.id]} onChange={event => void save(group, event.target.value as Preference)}>
        <option value="inherit">{t("Use the group default")}</option>
        <option value="notify">{t("Notify me")}</option>
        <option value="mute">{t("Mute new post alerts")}</option>
      </select>
    </label>)}
  </div>;
}
