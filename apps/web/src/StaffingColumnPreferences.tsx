import { useEffect, useState } from "react";
import "./staffing-column-preferences.css";

type ColumnOverride = { key: string; visible: boolean };
type ColumnOption = { key: string; name: string; visibleByDefault: boolean };
const path = "/api/events/staffing-column-preferences";

async function readOverrides(response: Response) {
  if (!response.ok) throw new Error();
  const body = await response.json() as { overrides?: ColumnOverride[] };
  if (!Array.isArray(body.overrides) || body.overrides.some(item =>
    typeof item?.key !== "string" || typeof item.visible !== "boolean")) throw new Error();
  return body.overrides;
}

export function useStaffingColumnPreferences(departmentId: string, csrfToken: string) {
  const [loaded, setLoaded] = useState<{ departmentId: string; overrides: ColumnOverride[] }>();
  const [failedDepartment, setFailedDepartment] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailedDepartment(undefined);
    void fetch(path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(readOverrides).then(overrides => {
        if (!controller.signal.aborted) setLoaded({ departmentId, overrides });
      }).catch(() => {
        if (!controller.signal.aborted) setFailedDepartment(departmentId);
      });
    return () => controller.abort();
  }, [departmentId, attempt]);

  async function save(choices: Map<string, boolean>) {
    const response = await fetch(path, {
      method: "PUT", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
      body: JSON.stringify({ overrides: Array.from(choices, ([key, visible]) => ({ key, visible })) }),
    });
    setLoaded({ departmentId, overrides: await readOverrides(response) });
  }

  return { overrides: loaded?.departmentId === departmentId ? loaded.overrides : undefined,
    loadFailed: failedDepartment === departmentId, retry: () => setAttempt(current => current + 1), save };
}

export function StaffingColumnPreferences({ options, preferences, onSaved, t }: {
  options: readonly ColumnOption[];
  preferences: ReturnType<typeof useStaffingColumnPreferences>;
  onSaved: () => void;
  t: (key: string) => string;
}) {
  const saved = new Map(preferences.overrides?.map(({ key, visible }) => [key, visible]));
  const [draft, setDraft] = useState<Map<string, boolean>>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<"success" | "error">();
  const selected = draft ?? saved;
  const changed = selected.size !== saved.size || Array.from(selected).some(([key, visible]) => saved.get(key) !== visible);

  function choose(option: ColumnOption, visible: boolean) {
    setDraft(current => {
      const next = new Map(current ?? saved);
      if (visible === option.visibleByDefault) next.delete(option.key);
      else next.set(option.key, visible);
      return next;
    });
    setFeedback(undefined);
  }

  async function save() {
    if (busy || !changed) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      await preferences.save(selected);
      setDraft(undefined);
      setFeedback("success");
      onSaved();
    } catch {
      setFeedback("error");
    } finally {
      setBusy(false);
    }
  }

  return <details className="staffing-column-preferences">
    <summary className="button button-secondary">{t("Staffing columns")}</summary>
    <div className="staffing-column-panel" aria-busy={busy}>
      <p>{t("Choose which staffing categories appear in your event list and roster.")}</p>
      {!preferences.overrides && (preferences.loadFailed
        ? <><p role="alert">{t("Could not load staffing columns.")}</p>
            <button className="button button-secondary" type="button" onClick={preferences.retry}>{t("Retry")}</button></>
        : <p role="status">{t("Loading staffing columns…")}</p>)}
      {preferences.overrides && <>
        <fieldset disabled={busy} aria-label={t("Staffing columns")}>
          {options.map(option => <label key={option.key}>
            <input type="checkbox" checked={selected.get(option.key) ?? option.visibleByDefault}
              onChange={event => choose(option, event.currentTarget.checked)} />
            {option.name}
          </label>)}
        </fieldset>
        <div className="staffing-column-actions">
          <button className="button button-secondary" type="button" disabled={busy || !selected.size}
            onClick={() => { setDraft(new Map()); setFeedback(undefined); }}>{t("Use category defaults")}</button>
          <button className="button button-primary" type="button" disabled={busy || !changed}
            onClick={() => void save()}>{t("Save columns")}</button>
        </div>
      </>}
      {feedback === "error" && <p role="alert">{t("Could not save staffing columns.")}</p>}
      {feedback === "success" && <p role="status">{t("Staffing columns saved.")}</p>}
    </div>
  </details>;
}
