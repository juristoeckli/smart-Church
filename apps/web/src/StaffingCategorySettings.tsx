import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";

type StaffingCategoryDraft = {
  name: string;
  description: string;
  memberVisible: boolean;
  hiddenByDefault: boolean;
  sortOrder: number;
};
export type StaffingCategory = StaffingCategoryDraft & { key: string };

const endpoint = "/api/events/staffing-categories";
const emptyDraft: StaffingCategoryDraft = { name: "", description: "", memberVisible: true, hiddenByDefault: false, sortOrder: 0 };
export const staffingCategoryKey = (name?: string) => name?.trim().toLowerCase() ?? "";

export function useStaffingCategories(departmentId: string) {
  const [data, setData] = useState<{ departmentId: string; categories: StaffingCategory[] }>();
  const [issue, setIssue] = useState<{ departmentId: string; message: string }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    setIssue(undefined);
    void fetch(endpoint, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const { categories } = await response.json() as { categories: StaffingCategory[] };
        if (!Array.isArray(categories)) throw new Error();
        if (!controller.signal.aborted) setData({ departmentId, categories });
      }).catch(() => {
        if (!controller.signal.aborted) setIssue({ departmentId, message: "Could not load staffing categories." });
      });
    return () => controller.abort();
  }, [departmentId, revision]);

  return {
    categories: data?.departmentId === departmentId ? data.categories : [],
    loading: data?.departmentId !== departmentId && issue?.departmentId !== departmentId,
    error: issue?.departmentId === departmentId ? issue.message : "",
    retry: () => setRevision(current => current + 1),
    onSaved: (category: StaffingCategory) => setData(current => current?.departmentId !== departmentId ? current : {
      departmentId, categories: [...current.categories.filter(item => item.key !== category.key), category],
    }),
  };
}

export function StaffingCategorySettings({ departmentId, location, csrfToken, directory, knownNames, onClose, onChanged, t }: {
  departmentId: string;
  location: string;
  csrfToken: string;
  directory: ReturnType<typeof useStaffingCategories>;
  knownNames: readonly string[];
  onClose: () => void;
  onChanged: () => void;
  t: (message: string) => string;
}) {
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState<StaffingCategoryDraft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const existingDraft = key === "" ? directory.categories.find(category => category.key === staffingCategoryKey(draft.name)) : undefined;
  const options = new Map(knownNames.map(name => [staffingCategoryKey(name), name]));
  for (const category of directory.categories) options.set(category.key, category.name);

  function choose(value: string) {
    setKey(value);
    setError("");
    setNotice("");
    setDraft(directory.categories.find(category => category.key === value) ?? { ...emptyDraft, name: options.get(value) ?? "" });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (existingDraft) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ name: draft.name, description: draft.description, memberVisible: draft.memberVisible,
          hiddenByDefault: draft.hiddenByDefault, sortOrder: draft.sortOrder }),
      });
      const category = await response.json() as StaffingCategory;
      if (!response.ok) throw new Error("Could not save the staffing category.");
      directory.onSaved(category);
      setKey(category.key);
      setDraft(category);
      setNotice("Staffing category saved.");
      onChanged();
    } catch {
      setError("Could not save the staffing category.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={event => {
    if (!saving && event.target === event.currentTarget) onClose();
  }}>
    <section className="modal event-details-modal" role="dialog" aria-modal="true" aria-labelledby="staffing-category-title">
      <div className="modal-heading"><div><h2 id="staffing-category-title">{t("Staffing categories")}</h2><p>{location}</p></div>
        <button className="icon-button" type="button" aria-label={t("Close staffing categories")} onClick={onClose} disabled={saving}><X size={18} /></button>
      </div>
      {directory.loading && <p role="status">{t("Loading staffing categories…")}</p>}
      {directory.error && <><p role="alert">{t(directory.error)}</p><button className="button button-secondary" type="button" onClick={directory.retry}>{t("Retry")}</button></>}
      {!directory.loading && !directory.error && <form className="qualification-manager-list" onSubmit={event => void save(event)}>
        <label>{t("Staffing category")}<select value={key} onChange={event => choose(event.target.value)} disabled={saving}>
          <option value="">{t("New staffing category")}</option>
          {[...options].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <div className="qualification-manager-fields">
          <label>{t("Name")}<input required maxLength={80} value={draft.name} readOnly={Boolean(key)} disabled={saving}
            onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /></label>
          <label>{t("Column order")}<input type="number" required min={0} max={10000} step={1} value={Number.isNaN(draft.sortOrder) ? "" : draft.sortOrder} disabled={saving}
            onChange={event => setDraft(current => ({ ...current, sortOrder: event.target.valueAsNumber }))} /></label>
        </div>
        <label>{t("Description")}<textarea rows={3} maxLength={500} value={draft.description} disabled={saving}
          onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} /></label>
        <label className="qualification-manager-active"><input type="checkbox" checked={draft.memberVisible} disabled={saving}
          onChange={event => setDraft(current => ({ ...current, memberVisible: event.target.checked }))} />{t("Show roles and assignees to everyone who can view events")}</label>
        <label className="qualification-manager-active"><input type="checkbox" checked={draft.hiddenByDefault} disabled={saving}
          onChange={event => setDraft(current => ({ ...current, hiddenByDefault: event.target.checked }))} />{t("Hide by default in the duty roster")}</label>
        {existingDraft && <p>{t("Choose the existing category from the list to edit its settings.")}</p>}
        {error && <p role="alert">{t(error)}</p>}
        {notice && <p role="status">{t(notice)}</p>}
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={saving || !draft.name.trim() || Boolean(existingDraft)}>
          {t(key ? "Save category" : "Add category")}
        </button></div>
      </form>}
    </section>
  </div>;
}
