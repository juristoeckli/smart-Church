import { useEffect, useState, type FormEvent } from "react";
import { translate } from "./i18n";

export type SongCategory = { id: string; name: string; canEdit: boolean };
export type SongCategories = { enabled: boolean; canManage: boolean; categories: SongCategory[] };
type CategorySubject = { subject: "member" | "group"; subjectId: string; displayName: string };
type CategoryGrant = CategorySubject & { permission: "view" | "edit" };
export const songCategoryPath = "/api/worship/song-categories";

const subjectKey = (entry: CategorySubject) => entry.subject + ":" + entry.subjectId;
const subjectLabel = (entry: CategorySubject) => entry.displayName +
  " · " + translate(entry.subject === "member" ? "events.songCategoryMember" : "events.songCategoryGroup");

export function WorshipSongCategories({ departmentId, csrfToken, enabled, categories, onChanged, onPolicyChanged }: {
  departmentId: string; csrfToken: string; enabled: boolean; categories: readonly SongCategory[];
  onChanged: () => void; onPolicyChanged: (enabled: boolean) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [grants, setGrants] = useState<CategoryGrant[]>([]);
  const [subjects, setSubjects] = useState<CategorySubject[]>([]);
  const [query, setQuery] = useState("");
  const [chosenSubject, setChosenSubject] = useState("");
  const [permission, setPermission] = useState<CategoryGrant["permission"]>("view");
  const [grantRevision, setGrantRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadingGrants, setLoadingGrants] = useState(false);
  const [error, setError] = useState("");
  const selected = categories.find(category => category.id === categoryId);

  useEffect(() => {
    if (!categoryId) return;
    const controller = new AbortController();
    setLoadingGrants(true);
    void fetch(songCategoryPath + "/" + categoryId + "/grants", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      return await response.json() as { grants: CategoryGrant[] };
    }).then(result => {
      if (!controller.signal.aborted) setGrants(result.grants);
    }).catch(() => {
      if (!controller.signal.aborted) setError(translate("events.songCategoryRequestFailed"));
    }).finally(() => { if (!controller.signal.aborted) setLoadingGrants(false); });
    return () => controller.abort();
  }, [departmentId, categoryId, grantRevision]);

  useEffect(() => {
    if (!categoryId) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void fetch(songCategoryPath + "/subjects?q=" + encodeURIComponent(query), {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error();
        return await response.json() as { subjects: CategorySubject[] };
      }).then(result => {
        if (!controller.signal.aborted) setSubjects(result.subjects);
      }).catch(() => {
        if (!controller.signal.aborted) setError(translate("events.songCategoryRequestFailed"));
      });
    }, 150);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [departmentId, categoryId, query]);

  function selectCategory(category?: SongCategory) {
    setCategoryId(category?.id ?? "");
    setName(category?.name ?? "");
    setChosenSubject("");
    setGrants([]);
    setError("");
  }

  async function mutate<T>(url: string, method: string, body?: object): Promise<T | undefined> {
    setBusy(true);
    setError("");
    try {
      const headers = { "x-department-id": departmentId, "x-csrf-token": csrfToken,
        ...(body ? { "content-type": "application/json" } : {}) };
      const response = await fetch(url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? translate("events.songCategoryRequestFailed"));
      }
      return response.status === 204 ? true as T : await response.json() as T;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translate("events.songCategoryRequestFailed"));
      return undefined;
    } finally { setBusy(false); }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await mutate<SongCategory>(selected ? songCategoryPath + "/" + selected.id : songCategoryPath,
      selected ? "PATCH" : "POST", { name });
    if (!saved) return;
    if (!selected) selectCategory(saved);
    else setName(saved.name);
    onChanged();
  }

  async function removeCategory() {
    if (!selected || !window.confirm(translate("events.songCategoryDelete") + " · " + selected.name + "?")) return;
    if (await mutate<boolean>(songCategoryPath + "/" + selected.id, "DELETE")) { selectCategory(); onChanged(); }
  }

  async function saveGrant(entry: CategorySubject, access: CategoryGrant["permission"] | null) {
    if (!await mutate<boolean>(songCategoryPath + "/" + categoryId + "/grants", "PUT", {
      subject: entry.subject, subjectId: entry.subjectId, permission: access,
    })) return;
    setGrantRevision(revision => revision + 1);
  }

  async function setPolicy(next: boolean) {
    if (!next && !window.confirm(translate("events.songCategoryConfirmDisable"))) return;
    const result = await mutate<{ enabled: boolean }>(songCategoryPath + "/settings", "PUT", { enabled: next });
    if (result) onPolicyChanged(result.enabled);
  }

  return <section className="worship-song-category-manager" aria-label={translate("events.songCategorySettings")}>
    <label className="qualification-manager-active"><input type="checkbox" checked={enabled} disabled={busy}
      onChange={event => void setPolicy(event.target.checked)} />{translate("events.songCategoryActive")}</label>
    <label>{translate("events.songAccessCategories")}<select value={categoryId} disabled={busy}
      onChange={event => selectCategory(categories.find(category => category.id === event.target.value))}>
      <option value="">{translate("events.songCategoryAdd")}</option>
      {categories.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}
    </select></label>
    <form className="worship-category-fields" onSubmit={event => void saveCategory(event)}>
      <label>{translate("events.songCategoryName")}<input maxLength={80} required value={name} onChange={event => setName(event.target.value)} /></label>
      <button className="button button-primary" type="submit" disabled={busy}>{translate("events.songCategorySave")}</button>
      {selected && <button className="button button-secondary" type="button" disabled={busy}
        onClick={() => void removeCategory()}>{translate("events.songCategoryDelete")}</button>}
    </form>
    {selected && <>
      <ul className="worship-category-grants" aria-busy={loadingGrants}>{grants.map(grant => <li key={subjectKey(grant)}>
        <span>{subjectLabel(grant)}</span>
        <span>{translate(grant.permission === "edit" ? "events.songCategoryEditAccess" : "events.songCategoryViewAccess")}</span>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => void saveGrant(grant, null)}>
          {translate("events.songCategoryRevoke")}
        </button>
      </li>)}</ul>
      <form className="worship-category-fields" onSubmit={event => {
        event.preventDefault();
        const subject = subjects.find(entry => subjectKey(entry) === chosenSubject);
        if (subject) void saveGrant(subject, permission);
      }}>
        <label>{translate("events.songCategoryFindSubject")}<input maxLength={80} value={query}
          onChange={event => { setQuery(event.target.value); setChosenSubject(""); setSubjects([]); }} /></label>
        <label>{translate("events.songCategorySubject")}<select required value={chosenSubject} onChange={event => setChosenSubject(event.target.value)}>
          <option value="">{translate("events.songCategoryChooseSubject")}</option>
          {subjects.map(entry => <option key={subjectKey(entry)} value={subjectKey(entry)}>{subjectLabel(entry)}</option>)}
        </select></label>
        <label>{translate("events.songCategoryPermission")}<select value={permission}
          onChange={event => setPermission(event.target.value === "edit" ? "edit" : "view")}>
          <option value="view">{translate("events.songCategoryViewAccess")}</option>
          <option value="edit">{translate("events.songCategoryEditAccess")}</option>
        </select></label>
        <button className="button button-primary" type="submit" disabled={!chosenSubject || busy}>{translate("events.songCategorySaveGrant")}</button>
      </form>
    </>}
    {error && <p role="alert" className="user-access-feedback user-access-feedback-error">{error}</p>}
  </section>;
}
