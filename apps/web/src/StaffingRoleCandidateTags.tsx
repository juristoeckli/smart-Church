import { useEffect, useState, type FormEvent } from "react";

type Settings = { tagIds: string[]; availableTags: { id: string; label: string }[]; groupConfigured: boolean };

export function StaffingRoleCandidateTags({ departmentId, roleId, csrfToken, onChanged, t }: {
  departmentId: string; roleId: string; csrfToken: string; onChanged: () => void; t: (message: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>();
  const [selected, setSelected] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const path = "/api/events/staffing-roles/" + encodeURIComponent(roleId) + "/candidate-tags";
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setSettings(undefined);
    setError("");
    setSaved(false);
    void fetch(path, { cache: "no-store", headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(async response => {
        const result = await response.json() as Settings & { error?: string };
        if (!response.ok || !Array.isArray(result.availableTags) || !Array.isArray(result.tagIds)) {
          throw new Error(result.error ?? "Could not load candidate tags.");
        }
        if (!controller.signal.aborted) {
          setSettings(result);
          setSelected(result.tagIds);
        }
      }).catch(cause => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load candidate tags.");
      });
    return () => controller.abort();
  }, [departmentId, open, path, retry]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(path, { method: "PUT", headers: {
        "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken,
      }, body: JSON.stringify({ tagIds: selected, expectedTagIds: settings.tagIds }) });
      const result = await response.json() as { tagIds?: string[]; error?: string };
      if (!response.ok || !Array.isArray(result.tagIds)) throw new Error(result.error ?? "Could not save candidate tags.");
      setSettings({ ...settings, tagIds: result.tagIds });
      setSelected(result.tagIds);
      setSaved(true);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save candidate tags.");
    } finally { setSaving(false); }
  }

  const tags = settings?.availableTags ?? [];
  const unavailable = settings?.tagIds.filter(id => !tags.some(tag => tag.id === id)) ?? [];
  const changed = Boolean(settings && (selected.length !== settings.tagIds.length || selected.some(id => !settings.tagIds.includes(id))));
  function toggle(id: string, checked: boolean) {
    setSelected(current => checked ? [...current, id] : current.filter(tagId => tagId !== id));
    setSaved(false);
  }

  return <details className="qualification-manager-list" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Candidate tags")}</summary>
    {open && <>
      {!settings && !error && <p role="status">{t("Loading candidate tags…")}</p>}
      {settings && <form onSubmit={event => void save(event)}>
        <p>{t("Suggest group members who match any selected tag. Other volunteers remain selectable.")}</p>
        {!settings.groupConfigured && <p>{t("Link an active candidate group before selecting tags.")}</p>}
        {settings.groupConfigured && tags.length === 0 && <p>{t("No active People tags are available.")}</p>}
        {[...tags, ...unavailable.map(id => ({ id, label: t("Unavailable tag") }))].map(tag => (
          <label className="qualification-manager-active" key={tag.id}>
            <input type="checkbox" checked={selected.includes(tag.id)} disabled={saving || (!selected.includes(tag.id)
              && (!settings.groupConfigured || selected.length >= 20 || unavailable.includes(tag.id)))}
              onChange={event => toggle(tag.id, event.target.checked)} />{tag.label}
          </label>
        ))}
        {changed && <button type="submit" className="button button-primary" disabled={saving || selected.some(id => unavailable.includes(id))}>
          {t("Save candidate tags")}
        </button>}
        {saved && <p role="status">{t("Candidate tags saved.")}</p>}
      </form>}
      {error && <p role="alert">{t(error)}{" "}
        <button type="button" className="button button-secondary" disabled={saving} onClick={() => setRetry(current => current + 1)}>{t("Try again")}</button></p>}
    </>}
  </details>;
}
