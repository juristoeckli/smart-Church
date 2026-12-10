import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "../../module-registry";
import { translationsForModule } from "../translations";
import "./website-people-import.css";

type Props = { departmentId: string; csrfToken: string; language: UserLanguage };
type Role = { kind: "managed"; roleId: string } | { kind: "legacy"; roleKey: string };
type Approval = Role & { groupId: string };
type RoleChoice = Role & { label: string; hidden?: boolean };
type Group = { groupId: string; name: string; roles: RoleChoice[] };
type Person = { contactId: string; firstName: string; lastName: string };
type ApprovalLabel = { approval: Approval; groupName: string | null; roleLabel: string | null };
type Settings = {
  revision: number;
  automatic: boolean;
  approvals: Approval[];
  approvalLabels: ApprovalLabel[];
  lastImportAt: string | null;
  nextImportAt: string | null;
  draftCount: number;
};
type Translate = (message: string) => string;
type Search = { q: string; offset: number; previousOffsets: number[] };
type ResultPage<T> = { rows: T[]; nextOffset: number | null };

const base = "/api/modules/people-records/website-people";
const translations = translationsForModule("people-records");
const initialSearch: Search = { q: "", offset: 0, previousOffsets: [] };
const maxApprovals = 100;
const refreshInterval = 60_000;
const staleSettings = "Website People import settings changed. Reload before saving.";
const responseErrors = new Set([
  staleSettings,
  "Site administrator access is required to manage Website People imports.",
  "Website People import is temporarily unavailable.",
  "People Records is disabled for this location.",
  "Choose valid Website People group roles.",
  "Choose each Website People group role only once.",
  "Choose available group roles from this location.",
  "Save Website People import settings before importing drafts.",
  "This location is read-only.",
]);

function roleKey(role: Role) {
  return role.kind === "managed" ? "managed:" + role.roleId : "legacy:" + role.roleKey;
}

function approvalKey(approval: Approval) {
  return approval.groupId + "/" + roleKey(approval);
}

async function websitePeopleRequest<T>(departmentId: string, path: string, signal: AbortSignal, mutation?: {
  method: "PUT" | "POST"; csrfToken: string; payload: object;
}): Promise<T> {
  const headers: Record<string, string> = { "x-department-id": departmentId };
  if (mutation) {
    headers["x-csrf-token"] = mutation.csrfToken;
    headers["content-type"] = "application/json";
  }
  const result = await fetch(base + path, {
    headers, signal, cache: "no-store",
    ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.payload) }),
  });
  if (!result.ok) {
    const error = await result.json().catch(() => null) as { error?: unknown } | null;
    const message = error?.error;
    if (typeof message === "string" && responseErrors.has(message)) throw new Error(message);
    throw new Error("Could not update Website People.");
  }
  return result.json() as Promise<T>;
}

function useSearchPage<T>(departmentId: string, resource: "source-groups" | "import-drafts", search: Search, revision: number) {
  const [result, setResult] = useState<ResultPage<T> | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError(false);
    const query = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    const key = resource === "source-groups" ? "groups" : "drafts";
    void websitePeopleRequest<Record<typeof key, T[]> & { nextOffset: number | null }>(
      departmentId, "/" + resource + "?" + query, controller.signal,
    ).then(data => {
      if (!controller.signal.aborted) setResult({ rows: data[key], nextOffset: data.nextOffset });
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [departmentId, resource, search, revision]);
  return { result, error };
}

function PeopleSearch({ search, onChange, label, t }: {
  search: Search; onChange: (next: Search) => void; label: string; t: Translate;
}) {
  const [query, setQuery] = useState(search.q);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onChange({ q: query.trim(), offset: 0, previousOffsets: [] });
  }
  return <form className="community-inline-actions" onSubmit={submit}>
    <label>{label}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)} /></label>
    <button className="button button-secondary" type="submit">{t("Search")}</button>
  </form>;
}

function PeoplePages({ search, nextOffset, onChange, t }: {
  search: Search; nextOffset: number | null; onChange: (next: Search) => void; t: Translate;
}) {
  const previousOffset = search.previousOffsets.at(-1);
  if (previousOffset === undefined && nextOffset === null) return null;
  return <div className="community-inline-actions">
    <button className="button button-secondary" type="button" disabled={previousOffset === undefined}
      onClick={() => {
        if (previousOffset !== undefined) onChange({ ...search, offset: previousOffset, previousOffsets: search.previousOffsets.slice(0, -1) });
      }}>{t("Previous page")}</button>
    <button className="button button-secondary" type="button" disabled={nextOffset === null}
      onClick={() => {
        if (nextOffset !== null) onChange({ ...search, offset: nextOffset, previousOffsets: [...search.previousOffsets, search.offset] });
      }}>{t("Next page")}</button>
  </div>;
}

function ApprovalPicker({ departmentId, approvals, disabled, onAdd, t }: {
  departmentId: string; approvals: ApprovalLabel[]; disabled: boolean;
  onAdd: (entry: ApprovalLabel) => void; t: Translate;
}) {
  const [search, setSearch] = useState<Search>(initialSearch);
  const [groupId, setGroupId] = useState("");
  const [selection, setSelection] = useState("");
  const { result, error } = useSearchPage<Group>(departmentId, "source-groups", search, 0);
  const group = result?.rows.find(item => item.groupId === groupId);
  const availableRoles = group?.roles.filter(role =>
    !approvals.some(({ approval }) => approvalKey(approval) === groupId + "/" + roleKey(role))) ?? [];
  const selectedRole = availableRoles.find(role => roleKey(role) === selection);
  const limitReached = approvals.length >= maxApprovals;

  function changeSearch(value: Search) {
    setSearch(value);
    setGroupId("");
    setSelection("");
  }

  function approve() {
    if (!group || !selectedRole || disabled || limitReached) return;
    const approval: Approval = selectedRole.kind === "managed"
      ? { groupId, kind: "managed", roleId: selectedRole.roleId }
      : { groupId, kind: "legacy", roleKey: selectedRole.roleKey };
    onAdd({ approval, groupName: group.name, roleLabel: selectedRole.label });
    setSelection("");
  }

  return <>
    <PeopleSearch search={search} onChange={changeSearch} label={t("Search source groups")} t={t} />
    {error && <p role="alert">{t("Could not load source groups.")}</p>}
    {!result && !error && <p role="status">{t("Loading source groups…")}</p>}
    {result && <>
      <fieldset disabled={disabled || limitReached}>
        <legend>{t("Approve a group role")}</legend>
        <label>{t("Source group")}
          <select value={groupId} onChange={event => { setGroupId(event.target.value); setSelection(""); }}>
            <option value="">{t(result.rows.length ? "Choose a group" : "No groups found.")}</option>
            {result.rows.map(row => <option value={row.groupId} key={row.groupId} data-no-translate>{row.name}</option>)}
          </select>
        </label>
        <label>{t("Source role")}
          <select value={selection} disabled={!availableRoles.length} onChange={event => setSelection(event.target.value)}>
            <option value="">{t("Choose a role")}</option>
            {availableRoles.map(role => <option value={roleKey(role)} key={roleKey(role)} data-no-translate>
              {role.label}{role.hidden ? " (" + t("Hidden role") + ")" : ""}
            </option>)}
          </select>
        </label>
        <button className="button button-secondary" type="button" disabled={!selectedRole} onClick={approve}>{t("Approve role")}</button>
      </fieldset>
      <PeoplePages search={search} nextOffset={result.nextOffset} onChange={changeSearch} t={t} />
    </>}
    {limitReached && <p>{t("You can approve up to 100 group roles.")}</p>}
  </>;
}

function DraftList({ departmentId, version, t }: { departmentId: string; version: number; t: Translate }) {
  const [search, setSearch] = useState<Search>(initialSearch);
  const { result, error } = useSearchPage<Person>(departmentId, "import-drafts", search, version);
  return <section aria-label={t("Imported People drafts")}>
    <h3>{t("Imported People drafts")}</h3>
    <PeopleSearch search={search} onChange={setSearch} label={t("Search imported drafts")} t={t} />
    {error && <p role="alert">{t("Could not load imported People drafts.")}</p>}
    {!result && !error && <p role="status">{t("Loading imported People drafts…")}</p>}
    {result && <>
      {result.rows.length ? <ul>{result.rows.map(person => <li data-no-translate key={person.contactId}>
        {person.firstName} {person.lastName}
      </li>)}</ul> : <p>{t("No imported drafts found.")}</p>}
      <PeoplePages search={search} nextOffset={result.nextOffset} onChange={setSearch} t={t} />
    </>}
  </section>;
}

function ImportPanel({ departmentId, csrfToken, language, expanded }: Props & { expanded: boolean }) {
  const t = (message: string) => translateModuleText(message, translations, language);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [approvals, setApprovals] = useState<ApprovalLabel[]>([]);
  const [automatic, setAutomatic] = useState(false);
  const [reload, setReload] = useState(0);
  const [draftVersion, setDraftVersion] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeMutation = useRef<AbortController | null>(null);

  function adopt(data: Settings) {
    setSettings(data);
    setApprovals(data.approvalLabels);
    setAutomatic(data.automatic);
    setDraftVersion(version => version + 1);
  }

  useEffect(() => {
    const request = new AbortController();
    setPending(true);
    setError("");
    setNotice("");
    void websitePeopleRequest<Settings>(departmentId, "/import-settings", request.signal).then(data => {
      if (!request.signal.aborted) adopt(data);
    }).catch(() => {
      if (!request.signal.aborted) setError("Could not load Website People settings.");
    }).finally(() => { if (!request.signal.aborted) setPending(false); });
    return () => request.abort();
  }, [departmentId, reload]);

  useEffect(() => () => activeMutation.current?.abort(), []);

  const savedRevision = settings?.revision;
  const scheduled = settings?.automatic;
  const lastImportAt = settings?.lastImportAt;
  const draftCount = settings?.draftCount;
  useEffect(() => {
    if (!expanded || !scheduled || pending || error === staleSettings) return;
    const request = new AbortController();
    let timeout: number;

    async function refresh() {
      try {
        const data = await websitePeopleRequest<Settings>(departmentId, "/import-settings", request.signal);
        if (request.signal.aborted || activeMutation.current) return;
        if (data.revision !== savedRevision) {
          setError(staleSettings);
          return;
        }
        setSettings(data);
        if (data.lastImportAt !== lastImportAt || data.draftCount !== draftCount) setDraftVersion(version => version + 1);
      } catch {
        if (request.signal.aborted) return;
      }
      timeout = window.setTimeout(() => void refresh(), refreshInterval);
    }

    timeout = window.setTimeout(() => void refresh(), refreshInterval);
    return () => {
      request.abort();
      window.clearTimeout(timeout);
    };
  }, [departmentId, expanded, savedRevision, scheduled, lastImportAt, draftCount, pending, error]);

  const dirty = Boolean(settings && (settings.automatic !== automatic || approvals.length !== settings.approvals.length
    || approvals.some((entry, index) => approvalKey(entry.approval) !== approvalKey(settings.approvals[index]))));

  async function mutate(action: "save" | "import") {
    if (!settings || pending || activeMutation.current || error === staleSettings) return;
    const controller = new AbortController();
    activeMutation.current = controller;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const expectedRevision = settings.revision;
      const data = await websitePeopleRequest<Settings>(departmentId, action === "save" ? "/import-settings" : "/import", controller.signal, {
        method: action === "save" ? "PUT" : "POST", csrfToken,
        payload: action === "save" ? { expectedRevision, automatic, approvals: approvals.map(entry => entry.approval) } : { expectedRevision },
      });
      if (controller.signal.aborted) return;
      adopt(data);
      setNotice(action === "save" ? "Website People import settings saved." : "Website People import finished.");
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update Website People.");
    } finally {
      if (activeMutation.current === controller) activeMutation.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return <section aria-label={t("Website People imports")} aria-busy={pending}>
    <p>{t("Import names from approved group roles as private website drafts.")}</p>
    {pending && !settings && <p role="status">{t("Loading Website People settings…")}</p>}
    {error && <><p role="alert">{t(error)}</p><button className="button button-secondary" type="button" disabled={pending}
      onClick={() => setReload(count => count + 1)}>{t("Reload saved import settings")}</button></>}
    {notice && <p role="status">{t(notice)}</p>}
    {settings && <>
      <h3>{t("Approved group roles")}</h3>
      {approvals.length ? <ul>{approvals.map((entry, index) => <li key={approvalKey(entry.approval)}>
        <span data-no-translate>{entry.groupName ?? t("Unavailable group")} · {entry.roleLabel ?? t("Unavailable role")}</span>{" "}
        <button className="button button-secondary" type="button" disabled={pending} onClick={() => {
          setApprovals(current => current.filter((_, approvalIndex) => approvalIndex !== index));
          setNotice("");
        }}>{t("Remove approval")}</button>
      </li>)}</ul> : <p>{t("No group roles are approved.")}</p>}
      <ApprovalPicker departmentId={departmentId} approvals={approvals} disabled={pending}
        onAdd={entry => { setApprovals(current => [...current, entry]); setNotice(""); }} t={t} />
      <label><input type="checkbox" checked={automatic} disabled={pending} onChange={event => {
        setAutomatic(event.target.checked);
        setNotice("");
      }} /> {t("Import every 30 minutes")}</label>
      <div className="community-inline-actions">
        <button className="button button-primary" type="button" disabled={pending || !dirty || error === staleSettings} onClick={() => void mutate("save")}>
          {t("Save import settings")}
        </button>
        <button className="button button-secondary" type="button" disabled={pending || dirty || settings.revision === 0 || error === staleSettings}
          onClick={() => void mutate("import")}>{t("Import now")}</button>
      </div>
      <dl><dt>{t("Imported drafts")}</dt><dd>{new Intl.NumberFormat(language).format(settings.draftCount)}</dd>
        <dt>{t("Last import")}</dt><dd>{settings.lastImportAt
          ? <time dateTime={settings.lastImportAt}>{new Date(settings.lastImportAt).toLocaleString(language)}</time> : t("Never")}</dd>
        <dt>{t("Next import")}</dt><dd>{settings.nextImportAt
          ? <time dateTime={settings.nextImportAt}>{new Date(settings.nextImportAt).toLocaleString(language)}</time> : t("Manual")}</dd>
      </dl>
      <DraftList departmentId={departmentId} version={draftVersion} t={t} />
    </>}
  </section>;
}

export function WebsitePeopleImportSettings(props: Props) {
  return <WebsitePeopleImportLocation key={props.departmentId} {...props} />;
}

function WebsitePeopleImportLocation(props: Props) {
  const [started, setStarted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  return <details className="group-tag-controls website-people-import" onToggle={event => {
    const open = event.currentTarget.open;
    setExpanded(open);
    if (open) setStarted(true);
  }}>
    <summary>{translateModuleText("Website People imports", translations, props.language)}</summary>
    {started && <ImportPanel {...props} expanded={expanded} />}
  </details>;
}
