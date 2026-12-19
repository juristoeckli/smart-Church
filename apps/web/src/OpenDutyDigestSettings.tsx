import { useEffect, useRef, useState } from "react";
import { StaffingGroupChecklist, type StaffingGroupChoice } from "./StaffingGroupChecklist";

const preferencesPath = "/api/events/open-duty-digest";
type DigestPreferences = { groupIds: string[]; emailAvailable: boolean; eligibleGroups?: { id: string; name: string }[] };

function visiblePreferences(preferences: DigestPreferences, canManage: boolean): DigestPreferences {
  if (canManage) return preferences;
  const eligibleIds = new Set(preferences.eligibleGroups?.map(group => group.id));
  return { ...preferences, groupIds: preferences.groupIds.filter(id => eligibleIds.has(id)) };
}

export function OpenDutyDigestSettings({ departmentId, csrfToken, canManage, groups, t }: {
  departmentId: string;
  csrfToken: string;
  canManage: boolean;
  groups?: readonly StaffingGroupChoice[];
  t: (message: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [preferences, setPreferences] = useState<DigestPreferences>();
  const [draft, setDraft] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const mutation = useRef<AbortController>(null);
  useEffect(() => () => mutation.current?.abort(), [departmentId]);

  useEffect(() => {
    if (!departmentId || (canManage && !open) || preferences) return;
    const controller = new AbortController();
    void fetch(preferencesPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result = visiblePreferences(await response.json() as DigestPreferences, canManage);
        if (!controller.signal.aborted) {
          setPreferences(result);
          setDraft(result.groupIds);
        }
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load weekly duty email settings.");
      });
    return () => controller.abort();
  }, [canManage, departmentId, open, preferences, retry]);

  async function save(groupIds: string[]) {
    if (mutation.current || !preferences) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(preferencesPath, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        cache: "no-store",
        body: JSON.stringify({ groupIds }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        if (controller.signal.aborted) return;
        if (!canManage && (response.status === 400 || response.status === 403)) setPreferences(undefined);
        throw new Error(result.error ?? "Could not save weekly duty email settings.");
      }
      const saved = visiblePreferences(await response.json() as DigestPreferences, canManage);
      if (controller.signal.aborted) return;
      setPreferences(saved);
      setDraft(saved.groupIds);
      setNotice(saved.groupIds.length ? "Weekly duty email settings saved." : "Weekly duty email is off.");
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not save weekly duty email settings.");
    } finally {
      if (mutation.current === controller) {
        mutation.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  if (!canManage && !preferences?.eligibleGroups?.length) return null;

  const selectableGroups: readonly StaffingGroupChoice[] | undefined = preferences?.eligibleGroups
    ?.map(group => ({ ...group, status: "active" })) ?? (canManage ? groups : undefined);
  const savedIds = preferences?.groupIds ?? [];
  const changed = draft.length !== savedIds.length || draft.some((id) => !savedIds.includes(id));

  return <details className="directory-card" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{t("Weekly open-duty email")}</summary>
    {open && <div className="stack" aria-busy={busy}>
      <p>{t("Every Monday at 08:00 local time, receive a list of unfilled, declined, or recently swapped duties in the next seven days for your selected groups.")}</p>
      {!preferences && !error && <p role="status">{t("Loading weekly duty email settings…")}</p>}
      {!preferences && error && <button className="button button-secondary" type="button" onClick={() => { setError(""); setRetry(value => value + 1); }}>{t("Retry")}</button>}
      {preferences && <>
        {!preferences.emailAvailable && <p>{t("Email delivery is unavailable for this account or location. You can still save your group selections.")}</p>}
        {!savedIds.length && !notice && <p>{t("Weekly duty email is off. Select groups and save to turn it on.")}</p>}
        <form className="stack" onSubmit={(event) => { event.preventDefault(); if (changed) void save(draft); }}>
          <StaffingGroupChecklist groups={selectableGroups} selectedIds={draft} savedIds={savedIds} disabled={busy}
            legend={t("Groups to follow")} onChange={(ids) => { setNotice(""); setDraft(ids); }} t={t} />
          <div className="event-heading-actions">
            <button className="button button-primary" type="submit" disabled={busy || !changed}>{t("Save email settings")}</button>
            {savedIds.length > 0 && <button className="button button-secondary" type="button" disabled={busy}
              onClick={() => void save([])}>{t("Turn off weekly email")}</button>}
          </div>
        </form>
      </>}
      {notice && <p role="status">{t(notice)}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </details>;
}
