import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { createPortal } from "react-dom";

const timeChoices = [
  ["any", "Any time"], ["prefer_mornings", "Prefer mornings"], ["prefer_evenings", "Prefer evenings"],
  ["mornings_only", "Mornings only"], ["evenings_only", "Evenings only"],
] as const;
const spouseChoices = [
  ["either", "No preference"], ["together", "Prefer the same day"], ["apart", "Prefer separate days"],
] as const;

type DutyPreference = {
  staffingRoleId: string;
  maximumPerMonth: number | null;
  timePreference: typeof timeChoices[number][0];
  spousePreference: typeof spouseChoices[number][0];
};

type DutyPreferenceData = {
  roles: Array<{ id: string; name: string; category?: string }>;
  preferences: DutyPreference[];
};

const defaults = { maximumPerMonth: null, timePreference: "any", spousePreference: "either" } as const;

export type DutyPreferenceTarget = { id: string; name: string; staffingRoleId?: string };

export function EventDutyPreferences({ departmentId, csrfToken, target, close, t }: {
  departmentId: string;
  csrfToken: string;
  target?: DutyPreferenceTarget;
  close: () => void;
  t: (message: string) => string;
}) {
  const [data, setData] = useState<DutyPreferenceData>();
  const [selection, setSelection] = useState("");
  const [draft, setDraft] = useState<Omit<DutyPreference, "staffingRoleId">>(defaults);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string }>();
  const path = "/api/events/duty-preferences";
  const targetId = target?.id;
  const initialRoleId = target?.staffingRoleId;
  const query = targetId ? "?contactId=" + encodeURIComponent(targetId) : "";

  useEffect(() => {
    const request = new AbortController();
    setLoadFailed(false);
    void fetch(path + query, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: request.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as DutyPreferenceData;
      if (request.signal.aborted) return;
      const roleId = result.roles.find(role => role.id === initialRoleId)?.id ?? result.roles[0]?.id ?? "";
      setData(result);
      setSelection(roleId);
      setDraft(result.preferences.find(preference => preference.staffingRoleId === roleId) ?? defaults);
    }).catch(() => {
      if (!request.signal.aborted) setLoadFailed(true);
    });
    return () => request.abort();
  }, [departmentId, initialRoleId, query, revision]);

  function selectRole(id: string) {
    setSelection(id);
    setDraft(data?.preferences.find(preference => preference.staffingRoleId === id) ?? defaults);
    setFeedback(undefined);
  }

  async function update(reset: boolean, event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!selection || busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const { maximumPerMonth, timePreference, spousePreference } = draft;
      const response = await fetch(path + "/" + encodeURIComponent(selection) + query, {
        method: reset ? "DELETE" : "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(!reset ? { "content-type": "application/json" } : {}) },
        ...(!reset ? { body: JSON.stringify({ maximumPerMonth, timePreference, spousePreference }) } : {}),
      });
      if (!response.ok) throw new Error();
      const saved = reset ? undefined : await response.json() as DutyPreference;
      setDraft(saved ?? defaults);
      setData(current => current && { ...current, preferences: [
        ...current.preferences.filter(preference => preference.staffingRoleId !== selection),
        ...(saved ? [saved] : []),
      ] });
      setFeedback({ ok: true, message: reset ? "Duty preferences reset." : "Duty preferences saved." });
    } catch {
      setFeedback({ ok: false, message: "Could not save duty preferences." });
    } finally {
      setBusy(false);
    }
  }

  const persisted = data?.preferences.some(preference => preference.staffingRoleId === selection);
  return createPortal(<div className="modal-backdrop" role="presentation" onMouseDown={event => {
    if (!busy && event.target === event.currentTarget) close();
  }}>
    <section className="modal event-details-modal" role="dialog" aria-modal="true" aria-labelledby="duty-preferences-heading">
      <header className="modal-heading"><div><h2 id="duty-preferences-heading">{t(target ? "Duty preferences" : "My duty preferences")}</h2>
        {target && <p>{target.name}</p>}</div>
        <button className="icon-button" type="button" disabled={busy} aria-label={t("Close duty preferences")} onClick={close}><X size={18} /></button>
      </header>
      {loadFailed ? <p role="alert">{t("Could not load duty preferences.")}{" "}<button className="button button-secondary"
        type="button" onClick={() => setRevision(value => value + 1)}>{t("Retry")}</button></p>
        : !data ? <p role="status">{t("Loading duty preferences…")}</p>
          : data.roles.length === 0 ? <p>{t("No active staffing roles are available.")}</p>
            : <form className="qualification-manager-list" onSubmit={event => void update(false, event)}>
              <fieldset disabled={busy} className="worship-editor">
                <label>{t("Staffing role")}<select value={selection} onChange={event => selectRole(event.currentTarget.value)}>
                  {data.roles.map(role => <option key={role.id} value={role.id}>{[role.category, role.name].filter(Boolean).join(" · ")}</option>)}
                </select></label>
                <label>{t("Maximum assignments per month")}<input type="number" min={0} max={100} step={1} placeholder={t("No limit")}
                  value={draft.maximumPerMonth ?? ""} onChange={event => {
                    const value = event.currentTarget.valueAsNumber;
                    setDraft(current => ({ ...current, maximumPerMonth: Number.isFinite(value) ? value : null }));
                  }} /></label>
                <label>{t("Preferred time")}<select value={draft.timePreference} onChange={event => {
                  const value = timeChoices.find(([key]) => key === event.currentTarget.value)?.[0] ?? "any";
                  setDraft(current => ({ ...current, timePreference: value }));
                }}>{timeChoices.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>
                <label>{t("Planning with spouse")}<select value={draft.spousePreference} onChange={event => {
                  const value = spouseChoices.find(([key]) => key === event.currentTarget.value)?.[0] ?? "either";
                  setDraft(current => ({ ...current, spousePreference: value }));
                }}>{spouseChoices.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>
                {feedback && <p role={feedback.ok ? "status" : "alert"}>{t(feedback.message)}</p>}
                <div className="form-actions">
                  {persisted && <button className="button button-secondary" type="button" onClick={() => void update(true)}>{t("Reset preferences")}</button>}
                  <button className="button button-primary" type="submit">{t("Save preferences")}</button>
                </div>
              </fieldset>
            </form>}
    </section>
  </div>, document.body);
}
