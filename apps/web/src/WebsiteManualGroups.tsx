import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "./module-registry";
import { translationsForModule } from "./modules/translations";
import "./website-groups-settings.css";
import { WebsiteContentImageEditor } from "./WebsiteContentImageEditor";

type Props = { departmentId: string; csrfToken: string; language: UserLanguage };
type Choice = { id: string; name: string };
type Fields = {
  title: string; summary: string; weekday: number | null; startTime: string | null;
  meetingName: string | null; meetingAddress: string | null; categoryId: string | null; targetGroupId: string | null;
  ageGroupIds: string[]; signupGroupId: string | null;
};
type ManualGroup = Fields & { id: string; revision: number; publishedAt: string | null; signupGroupName: string | null };
type Draft = Fields & { id?: string; revision?: number; signupGroupName?: string | null };
type Settings = { pageId: string | null; enabled: boolean; categories: Choice[]; targetGroups: Choice[]; ageGroups: Choice[] };
type ManualPage = { groups: ManualGroup[]; nextOffset: number | null };
type ChoicesPage = { groups: Choice[]; nextOffset: number | null };
type Translate = (message: string) => string;
type Change = { method: "POST" | "PUT" | "DELETE"; body: object };
type ManualAction = "publish" | "withdraw" | "duplicate" | "delete";

const base = "/api/modules/community/website-groups";
const publicBase = "/api/public/community/website-groups/";
const translations = translationsForModule("core-groups");
const freshGroup: Draft = {
  title: "", summary: "", weekday: null, startTime: null, meetingName: null, meetingAddress: null, categoryId: null,
  targetGroupId: null, ageGroupIds: [], signupGroupId: null,
};

async function req<T>({ departmentId, csrfToken }: Props, path: string, signal: AbortSignal, change?: Change) {
  const response = await fetch(base + path, {
    cache: "no-store", signal,
    headers: { "x-department-id": departmentId, ...(change && { "x-csrf-token": csrfToken, "content-type": "application/json" }) },
    ...(change && { method: change.method, body: JSON.stringify(change.body) }),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok) {
    const message = data?.error;
    throw new Error(response.status < 500 && typeof message === "string" && message.length <= 180
      ? message : "Could not update the standalone website group.");
  }
  return data as T;
}

function ChoiceSelect({ choices, value, label, onChange, t }: {
  choices: Choice[]; value: string | null; label: string; onChange: (value: string | null) => void; t: Translate;
}) {
  return <label>{label}<select value={value ?? ""} onChange={event => onChange(event.target.value || null)}>
    <option value="">{t("None")}</option>
    {value && !choices.some(choice => choice.id === value) && <option value={value}>{t("Unavailable website group choice")}</option>}
    {choices.map(choice => <option value={choice.id} key={choice.id} data-no-translate>{choice.name}</option>)}
  </select></label>;
}

function SignupChooser({ scope, selected, selectedName, onChange, t }: {
  scope: Props; selected: string | null; selectedName?: string | null; onChange: (choice: Choice | null) => void; t: Translate;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0, previous: [] as number[] });
  const [page, setPage] = useState<ChoicesPage | null>(null);
  const [error, setError] = useState(false);
  const { departmentId, csrfToken, language } = scope;
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setPage(null);
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void req<ChoicesPage>({ departmentId, csrfToken, language }, "/manual-signup-groups?" + params, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPage(data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, search]);
  const groups = page?.groups ?? [];
  const previous = search.previous.at(-1);
  const nextOffset = page?.nextOffset;
  return <section aria-label={t("Optional public signup form")}>
    <h4>{t("Optional public signup form")}</h4>
    <form className="community-inline-actions" onSubmit={event => {
      event.preventDefault();
      setSearch({ q: query.trim(), offset: 0, previous: [] });
    }}>
      <label>{t("Search groups with public signup")}<input type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} /></label>
      <button type="submit">{t("Search")}</button>
    </form>
    {error && <p role="alert">{t("Could not load public signup choices.")}</p>}
    <label>{t("Public signup group")}
      <select value={selected ?? ""} onChange={event => onChange(groups.find(group => group.id === event.target.value) ?? null)}>
        <option value="">{t("None")}</option>
        {selected && !groups.some(group => group.id === selected) && <option value={selected} data-no-translate>
          {selectedName ?? t("Unavailable signup group")}
        </option>}
        {groups.map(group => <option key={group.id} value={group.id} data-no-translate>{group.name}</option>)}
      </select>
    </label>
    <div className="community-inline-actions">
      {previous !== undefined && <button type="button" onClick={() => setSearch({
        ...search, offset: previous, previous: search.previous.slice(0, -1),
      })}>{t("Previous page")}</button>}
      {nextOffset != null && <button type="button" onClick={() => setSearch({
        ...search, offset: nextOffset, previous: [...search.previous, search.offset],
      })}>{t("Next page")}</button>}
    </div>
  </section>;
}

function ManualEditor({ scope, settings, draft, t, disabled, edit, save, cancel }: {
  scope: Props; settings: Settings | null; draft: Draft; t: Translate; disabled: boolean;
  edit: (change: Partial<Draft>) => void; save: () => void; cancel: () => void;
}) {
  const weekdayFormat = new Intl.DateTimeFormat(scope.language, { weekday: "long", timeZone: "UTC" });
  return <fieldset disabled={disabled}>
    <legend>{t(draft.id ? "Edit standalone website group" : "Create standalone website group")}</legend>
    <label>{t("Website group title")}<input required maxLength={120} value={draft.title} onChange={e => edit({ title: e.target.value })} /></label>
    <label>{t("Website group description")}<textarea maxLength={1000} rows={4} value={draft.summary} onChange={e => edit({ summary: e.target.value })} /></label>
    <label>{t("Meeting weekday")}<select value={draft.weekday ?? ""} onChange={e => edit({ weekday: e.target.value ? Number(e.target.value) : null })}>
      <option value="">{t("None")}</option>
      {[1, 2, 3, 4, 5, 6, 7].map(day => <option value={day} key={day}>
        {weekdayFormat.format(new Date(Date.UTC(2024, 0, day)))}
      </option>)}
    </select></label>
    <label>{t("Local meeting start time")}<input type="time" value={draft.startTime ?? ""} onChange={e => edit({ startTime: e.target.value || null })} /></label>
    <label>{t("Public meeting place")}<input maxLength={120} value={draft.meetingName ?? ""} onChange={e => edit({ meetingName: e.target.value || null })} /></label>
    <label>{t("Public meeting address")}<textarea maxLength={500} rows={3} value={draft.meetingAddress ?? ""} onChange={e => edit({ meetingAddress: e.target.value || null })} /></label>
    <ChoiceSelect choices={settings?.categories ?? []} value={draft.categoryId} label={t("Group category")} onChange={categoryId => edit({ categoryId })} t={t} />
    <ChoiceSelect choices={settings?.targetGroups ?? []} value={draft.targetGroupId} label={t("Target group")} onChange={targetGroupId => edit({ targetGroupId })} t={t} />
    {(settings?.ageGroups.length || draft.ageGroupIds.length > 0) && <fieldset>
      <legend>{t("Age groups")}</legend>
      {[...(settings?.ageGroups ?? []), ...draft.ageGroupIds.filter(id => !settings?.ageGroups.some(choice => choice.id === id))
        .map(id => ({ id, name: t("Unavailable website group choice") }))].map(choice =>
        <label key={choice.id}><input type="checkbox" checked={draft.ageGroupIds.includes(choice.id)}
          onChange={e => edit({ ageGroupIds: e.target.checked ? [...draft.ageGroupIds, choice.id] : draft.ageGroupIds.filter(id => id !== choice.id) })} />
          <span data-no-translate>{choice.name}</span></label>)}
    </fieldset>}
    <SignupChooser scope={scope} selected={draft.signupGroupId} selectedName={draft.signupGroupName}
      onChange={choice => edit({ signupGroupId: choice?.id ?? null, signupGroupName: choice?.name ?? null })} t={t} />
    <div className="community-inline-actions">
      <button type="button" className="button button-primary" disabled={!draft.title.trim()} onClick={save}>{t("Save website group")}</button>
      <button type="button" onClick={cancel}>{t("Cancel")}</button>
    </div>
  </fieldset>;
}

function ManualGroupsPanel(props: Props) {
  const { departmentId, csrfToken, language } = props;
  const t = (value: string) => translateModuleText(value, translations, language);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [page, setPage] = useState<ManualPage | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [remove, setRemove] = useState<ManualGroup | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0 });
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const mutation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const scope = { departmentId, csrfToken, language };
    setLoading(true);
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void Promise.all([
      req<Settings>(scope, "/settings", controller.signal),
      req<ManualPage>(scope, "/manual-groups?" + params, controller.signal),
    ]).then(([options, records]) => {
      if (!controller.signal.aborted) { setSettings(options); setPage(records); }
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load standalone website groups.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, search, reload]);

  useEffect(() => () => mutation.current?.abort(), []);

  async function change(path: string, values: Change, message: string) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true); setStatus(""); setError("");
    try {
      await req<ManualGroup>(props, path, controller.signal, values);
      if (!controller.signal.aborted) {
        setDraft(null); setRemove(null); setStatus(message); setReload(count => count + 1);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update the standalone website group.");
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function save() {
    if (!draft?.title.trim()) return;
    const { id, revision, title, summary, weekday, startTime, meetingName, meetingAddress,
      categoryId, targetGroupId, ageGroupIds, signupGroupId } = draft;
    const fields = {
      title: title.trim(), summary: summary.trim(), weekday, startTime,
      meetingName: meetingName?.trim() || null, meetingAddress: meetingAddress?.trim() || null,
      categoryId, targetGroupId, ageGroupIds, signupGroupId,
    };
    void change("/manual-groups" + (id ? "/" + id : ""), {
      method: id ? "PUT" : "POST", body: id ? { ...fields, expectedRevision: revision } : fields,
    }, "Standalone website group saved.");
  }

  function mutate(group: ManualGroup, mode: ManualAction) {
    const prefix = "/manual-groups/" + group.id;
    const status = {
      publish: "Standalone website group published.", withdraw: "Standalone website group withdrawn.",
      duplicate: "Standalone website group duplicated as a draft.", delete: "Standalone website group deleted.",
    }[mode];
    void change(mode === "delete" ? prefix : prefix + "/" + mode, {
      method: mode === "delete" ? "DELETE" : "POST", body: { expectedRevision: group.revision },
    }, status);
  }

  const disabled = loading || busy;
  const next = page?.nextOffset;
  return <section className="website-groups-panel" aria-label={t("Standalone website groups")} aria-busy={disabled}>
    {status && <p role="status">{t(status)}</p>}
    {error && <><p role="alert">{t(error)}</p><button type="button" disabled={disabled} onClick={() => {
      setError(""); setDraft(null); setRemove(null); setReload(count => count + 1);
    }}>{t("Reload standalone website groups")}</button></>}
    <form className="community-inline-actions" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setSearch({ q: query.trim(), offset: 0 });
    }}>
      <label>{t("Search standalone website groups")}<input type="search" value={query} maxLength={120} onChange={e => setQuery(e.target.value)} /></label>
      <button type="submit" disabled={disabled}>{t("Search")}</button>
      <button type="button" className="button button-secondary" disabled={disabled || Boolean(draft) || Boolean(remove)}
        onClick={() => setDraft(freshGroup)}>{t("Create standalone website group")}</button>
    </form>
    {loading && <p role="status">{t("Loading standalone website groups…")}</p>}
    {page && (page.groups.length ? <ul>{page.groups.map(group => <li key={group.id}>
      <strong data-no-translate>{group.title}</strong>{" · "}{t(group.publishedAt ? "Published" : "Draft")}
      <div className="community-inline-actions">
        {settings?.pageId && settings.enabled && group.publishedAt && <a target="_blank" rel="noopener noreferrer"
          href={publicBase + settings.pageId + "/groups/" + group.id}>{t("Open website group")}</a>}
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setDraft(group)}>{t("Edit website group")}</button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => mutate(group, group.publishedAt ? "withdraw" : "publish")}>
          {t(group.publishedAt ? "Withdraw website group" : "Publish website group")}
        </button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => mutate(group, "duplicate")}>{t("Duplicate website group")}</button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setRemove(group)}>{t("Delete website group")}</button>
      </div>
    </li>)}</ul> : <p>{t("No standalone website groups found.")}</p>)}
    <div className="community-inline-actions">
      {search.offset > 0 && <button type="button" onClick={() => setSearch({ ...search, offset: Math.max(0, search.offset - 50) })}>{t("Previous page")}</button>}
      {next != null && <button type="button" onClick={() => setSearch({ ...search, offset: next })}>{t("Next page")}</button>}
    </div>
    {draft && <ManualEditor scope={props} settings={settings} draft={draft} t={t} disabled={disabled}
      edit={patch => setDraft(current => current && ({ ...current, ...patch }))} save={save} cancel={() => setDraft(null)} />}
    {draft?.id && <WebsiteContentImageEditor key={draft.id} base={base} kind="manual" id={draft.id}
      departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {remove && <section className="module-card" aria-label={t("Confirm website group deletion")}>
      <h4>{t("Delete website group")}</h4>
      <p data-no-translate>{remove.title}</p>
      <button type="button" disabled={disabled} onClick={() => mutate(remove, "delete")}>{t("Confirm")}</button>{" "}
      <button type="button" disabled={disabled} onClick={() => setRemove(null)}>{t("Cancel")}</button>
    </section>}
  </section>;
}

export function WebsiteManualGroups(props: Props) {
  return <WebsiteManualGroupsLocation key={props.departmentId} {...props} />;
}

function WebsiteManualGroupsLocation(props: Props) {
  const [started, setStarted] = useState(false);
  return <details className="group-tag-controls website-groups-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{translateModuleText("Standalone website groups", translations, props.language)}</summary>
    {started && <ManualGroupsPanel {...props} />}
  </details>;
}
