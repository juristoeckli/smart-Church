import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "../../module-registry";
import { translationsForModule } from "../translations";
import "./website-people-import.css";

type Props = { departmentId: string; csrfToken: string; language: UserLanguage };
type Tag = { id: string; revision: number; label: string; slug: string; sortOrder: number; visible: boolean };
type Selections = { visitorTagIds: string[]; contentTagIds: string[] };
type Settings = Selections & { revision: number; tags: Tag[] };
type TagDraft = Omit<Tag, "id" | "revision"> & { id?: string; revision?: number };
type CardAssignment = { revision: number; tagIds: string[] };
type Translate = (message: string) => string;
const base = "/api/modules/people-records/website-people";
const translations = translationsForModule("people-records");
const maxTags = 100;
const newTag: TagDraft = { label: "", slug: "", sortOrder: 0, visible: true };

async function tagRequest<T>(
  { departmentId, csrfToken }: Props,
  route: string,
  signal: AbortSignal,
  change?: { method: "POST" | "PUT" | "DELETE"; body: object },
) {
  const response = await fetch(base + route, {
    signal, cache: "no-store",
    headers: { "x-department-id": departmentId, ...(change && { "x-csrf-token": csrfToken, "content-type": "application/json" }) },
    ...(change && { method: change.method, body: JSON.stringify(change.body) }),
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok) {
    const error = result?.error;
    throw new Error(response.status < 500 && typeof error === "string" && error.length <= 180
      ? error : "Could not update Website People tags.");
  }
  return result as T;
}

function TagSelection({ tags, selected, label, onChange, t }: {
  tags: Tag[]; selected: string[]; label: string; onChange: (value: string[]) => void; t: Translate;
}) {
  const [next, setNext] = useState("");
  const names = new Map(tags.map(tag => [tag.id, tag.label]));
  const available = tags.filter(tag => tag.visible && !selected.includes(tag.id));
  const atLimit = selected.length >= maxTags;
  function move(index: number, direction: -1 | 1) {
    const reordered = [...selected];
    const target = index + direction;
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    onChange(reordered);
  }
  return <fieldset>
    <legend>{label}</legend>
    {selected.length ? <ul>{selected.map((id, index) => <li key={id}>
      <span data-no-translate>{names.get(id) ?? t("Unavailable website tag")}</span>{" "}
      <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>{t("Move up")}</button>{" "}
      <button type="button" disabled={index === selected.length - 1} onClick={() => move(index, 1)}>{t("Move down")}</button>{" "}
      <button type="button" onClick={() => onChange(selected.filter(value => value !== id))}>{t("Remove tag selection")}</button>
    </li>)}</ul> : <p>{t("No tags selected.")}</p>}
    <label>{t("Public tag")}
      <select value={next} disabled={atLimit || !available.length} onChange={event => setNext(event.target.value)}>
        <option value="">{t("Choose a public tag")}</option>
        {available.map(tag => <option value={tag.id} key={tag.id} data-no-translate>{tag.label}</option>)}
      </select>
    </label>
    <button type="button" disabled={atLimit || !available.some(tag => tag.id === next)} onClick={() => {
      onChange([...selected, next]);
      setNext("");
    }}>{t("Add tag selection")}</button>
  </fieldset>;
}

function TagCatalog({ scope }: { scope: Props }) {
  const t = (message: string) => translateModuleText(message, translations, scope.language);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selection, setSelection] = useState<Selections>({ visitorTagIds: [], contentTagIds: [] });
  const [draft, setDraft] = useState<TagDraft | null>(null);
  const [remove, setRemove] = useState<Tag | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mutation = useRef<AbortController | null>(null);
  const { departmentId, csrfToken, language } = scope;
  const signature = (value: Selections) => JSON.stringify([value.visitorTagIds, value.contentTagIds]);
  const dirty = Boolean(settings && signature(settings) !== signature(selection));

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void tagRequest<Settings>({ departmentId, csrfToken, language }, "/tag-settings", controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setSettings(data);
      setSelection({ visitorTagIds: data.visitorTagIds, contentTagIds: data.contentTagIds });
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load Website People tags.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, version]);

  useEffect(() => () => mutation.current?.abort(), []);

  async function change(
    route: string, method: "POST" | "PUT" | "DELETE", values: object, message: string, close: () => void,
  ) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await tagRequest(scope, route, controller.signal, { method, body: values });
      if (controller.signal.aborted) return;
      close();
      setNotice(message);
      setVersion(value => value + 1);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update Website People tags.");
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function saveTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || dirty || !draft.label.trim()) return;
    const values = { label: draft.label.trim(), sortOrder: draft.sortOrder, visible: draft.visible };
    if (draft.id) void change("/tags/" + draft.id, "PUT", { ...values, expectedRevision: draft.revision }, "Website tag saved.", () => setDraft(null));
    else void change("/tags", "POST", { ...values, ...(draft.slug.trim() ? { slug: draft.slug.trim() } : {}) }, "Website tag created.", () => setDraft(null));
  }

  const disabled = busy || loading;
  return <section aria-label={t("Website People topics")} aria-busy={disabled}>
    {notice && <p role="status">{t(notice)}</p>}
    {error && <><p role="alert">{t(error)}</p><button type="button" disabled={disabled} onClick={() => {
      setError(""); setDraft(null); setRemove(null); setVersion(value => value + 1);
    }}>{t("Reload Website People tags")}</button></>}
    {settings && <>
      <form onSubmit={event => {
        event.preventDefault();
        void change("/tag-settings", "PUT", { ...selection, expectedRevision: settings.revision }, "Website tag settings saved.", () => {});
      }}>
        <fieldset disabled={disabled || Boolean(draft) || Boolean(remove)}>
          <legend>{t("Public page tag settings")}</legend>
          <TagSelection tags={settings.tags} selected={selection.visitorTagIds} label={t("Visitor topic filters")} t={t}
            onChange={visitorTagIds => setSelection({ ...selection, visitorTagIds })} />
          <TagSelection tags={settings.tags} selected={selection.contentTagIds} label={t("Show cards with these tags")} t={t}
            onChange={contentTagIds => setSelection({ ...selection, contentTagIds })} />
          <button type="submit" className="button button-primary" disabled={!dirty}>{t("Save tag settings")}</button>
        </fieldset>
      </form>
      <h3>{t("Website tags")}</h3>
      <button type="button" className="button button-secondary" disabled={disabled || dirty || Boolean(draft) || Boolean(remove)}
        onClick={() => setDraft(newTag)}>{t("Create website tag")}</button>
      {settings.tags.length ? <ul>{settings.tags.map(tag => <li key={tag.id}>
        <strong data-no-translate>{tag.label}</strong> <code>{tag.slug}</code> <span>{t(tag.visible ? "Public tag" : "Private tag")}</span>{" "}
        <button type="button" disabled={disabled || dirty || Boolean(draft) || Boolean(remove)} onClick={() => setDraft(tag)}>{t("Edit website tag")}</button>{" "}
        <button type="button" disabled={disabled || dirty || Boolean(draft) || Boolean(remove)} onClick={() => setRemove(tag)}>{t("Delete website tag")}</button>
      </li>)}</ul> : <p>{t("No website tags created.")}</p>}
    </>}
    {remove && <section className="module-card" aria-label={t("Confirm website tag deletion")}>
      <h4>{t("Delete website tag")}</h4>
      <p data-no-translate>{remove.label}</p>
      <button type="button" disabled={disabled} onClick={() => {
        void change("/tags/" + remove.id, "DELETE", { expectedRevision: remove.revision }, "Website tag deleted.", () => setRemove(null));
      }}>{t("Confirm")}</button>{" "}
      <button type="button" disabled={disabled} onClick={() => setRemove(null)}>{t("Cancel")}</button>
    </section>}
    {draft && <form onSubmit={saveTag}>
      <fieldset disabled={disabled || dirty}>
        <legend>{t(draft.id ? "Edit website tag" : "Create website tag")}</legend>
        <label>{t("Website tag label")}<input required maxLength={120} value={draft.label} onChange={event => setDraft({ ...draft, label: event.target.value })} /></label>
        <label>{t("Tag link suffix")}<input maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={Boolean(draft.id)} value={draft.slug}
          onChange={event => setDraft({ ...draft, slug: event.target.value })} /></label>
        <label>{t("Tag sort order")}<input type="number" min={0} max={10_000} required value={draft.sortOrder}
          onChange={event => setDraft({ ...draft, sortOrder: Number(event.target.value) })} /></label>
        <label><input type="checkbox" checked={draft.visible} onChange={event => setDraft({ ...draft, visible: event.target.checked })} /> {t("Make tag public")}</label>
        <button type="submit" className="button button-primary">{t("Save website tag")}</button>{" "}
        <button type="button" onClick={() => setDraft(null)}>{t("Cancel")}</button>
      </fieldset>
    </form>}
  </section>;
}

export function WebsitePeopleTags(props: Props) {
  return <WebsitePeopleTagsLocation key={props.departmentId} {...props} />;
}

function WebsitePeopleTagsLocation(props: Props) {
  const [opened, setOpened] = useState(false);
  return <details className="group-tag-controls website-people-import"
    onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{translateModuleText("Website People topics", translations, props.language)}</summary>
    {opened && <TagCatalog scope={props} />}
  </details>;
}

export function WebsitePeopleCardTags({ cardId, onClose, onChange, ...scope }: Props & {
  cardId: string; onClose: () => void; onChange: () => void;
}) {
  const t = (message: string) => translateModuleText(message, translations, scope.language);
  const [tags, setTags] = useState<Tag[]>([]);
  const [initial, setInitial] = useState<CardAssignment | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mutation = useRef<AbortController | null>(null);
  const { departmentId, csrfToken, language } = scope;
  const path = "/cards/" + cardId + "/tags";
  useEffect(() => {
    const controller = new AbortController();
    const options = { departmentId, csrfToken, language };
    setInitial(null);
    setError("");
    void Promise.all([
      tagRequest<{ tags: Tag[] }>(options, "/tags", controller.signal),
      tagRequest<CardAssignment>(options, path, controller.signal),
    ]).then(([catalog, current]) => {
      if (!controller.signal.aborted) { setTags(catalog.tags); setInitial(current); setSelection(current.tagIds); }
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load person card tags."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, path, version]);

  useEffect(() => () => mutation.current?.abort(), []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!initial || mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await tagRequest<CardAssignment>(scope, path, controller.signal, {
        method: "PUT", body: { expectedRevision: initial.revision, tagIds: selection },
      });
      if (!controller.signal.aborted) {
        setInitial(saved); setSelection(saved.tagIds); setNotice("Person card tags saved."); onChange();
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update Website People tags.");
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const selected = new Set(selection);
  const dirty = Boolean(initial && (initial.tagIds.length !== selected.size || initial.tagIds.some(id => !selected.has(id))));
  return <section className="module-card" aria-label={t("Person card tags")} aria-busy={busy}>
    <h4>{t("Person card tags")}</h4>
    {error && <><p role="alert">{t(error)}</p><button type="button" disabled={busy} onClick={() => setVersion(value => value + 1)}>
      {t("Reload Website People tags")}
    </button></>}
    {notice && <p role="status">{t(notice)}</p>}
    {initial && <form onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>{t("Assign website tags")}</legend>
        {tags.length ? tags.map(tag => <label key={tag.id}>
          <input type="checkbox" checked={selected.has(tag.id)} disabled={selected.size >= maxTags && !selected.has(tag.id)}
            onChange={event => setSelection(event.target.checked ? [...selection, tag.id] : selection.filter(id => id !== tag.id))} />
          <span data-no-translate>{tag.label}</span>{!tag.visible && <> · {t("Private tag")}</>}
        </label>) : <p>{t("No website tags created.")}</p>}
        <button type="submit" className="button button-primary" disabled={!dirty}>{t("Save person card tags")}</button>
      </fieldset>
    </form>}
    <button type="button" disabled={busy} onClick={onClose}>{t("Close card tags")}</button>
  </section>;
}
