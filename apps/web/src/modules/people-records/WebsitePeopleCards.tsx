import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "../../module-registry";
import { translationsForModule } from "../translations";
import { WebsitePeoplePortrait } from "./WebsitePeoplePortrait";
import { WebsitePeopleCardTags } from "./WebsitePeopleTags";
import "./website-people-import.css";

type Props = {
  departmentId: string;
  csrfToken: string;
  language: UserLanguage;
  onOpenContact: (contactId: string) => void;
};
type Publication = {
  revision: number; pageId: string | null; title: string; enabled: boolean; showEmail: boolean; showPhone: boolean; showPortraits: boolean; showContact?: boolean;
};
type CardFields = {
  contactId: string | null; firstName: string | null; lastName: string | null; roleTitle: string; description: string;
  email: string | null; phone: string | null; showEmail: boolean; showPhone: boolean;
};
type Card = CardFields & {
  id: string; revision: number; publishedAt: string | null; manualConsentAt: string | null;
  sourceEligible: boolean | null; websiteConsent: boolean | null;
};
type Person = { contactId: string; firstName: string; lastName: string };
type Directory = { cards: Card[]; nextOffset: number | null };
type DraftDirectory = { drafts: Person[]; nextOffset: number | null };
type Draft = CardFields & { id: string | null; revision: number; sourceName?: string };
type CardAction = "publish" | "unpublish" | "duplicate" | "delete";
type Translate = (message: string) => string;
const translations = translationsForModule("people-records");
const base = "/api/modules/people-records/website-people";
const publicationRoute = "/api/public/people-records/website-people/";
const staleReload = "Reload to see the current Website People cards and settings.";

const emptyDraft: Draft = {
  id: null, revision: 0, contactId: null, firstName: "", lastName: "", roleTitle: "", description: "",
  email: null, phone: null, showEmail: false, showPhone: false,
};

class WebsitePeopleError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function request<T>(scope: Pick<Props, "departmentId" | "csrfToken">, path: string, signal: AbortSignal, mutation?: {
  method: "PUT" | "POST" | "DELETE"; body: object;
}) {
  const response = await fetch(base + path, {
    cache: "no-store", signal,
    headers: {
      "x-department-id": scope.departmentId,
      ...(mutation && { "x-csrf-token": scope.csrfToken, "content-type": "application/json" }),
    },
    ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.body) }),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok) {
    const message = data?.error;
    throw new WebsitePeopleError(response.status, response.status < 500 && typeof message === "string" && message.length <= 170
      ? message : "Website People request failed.");
  }
  return data as T;
}

function editCard(card: Card): Draft {
  return {
    id: card.id, revision: card.revision, contactId: card.contactId, firstName: card.contactId ? null : card.firstName,
    lastName: card.contactId ? null : card.lastName, roleTitle: card.roleTitle, description: card.description,
    email: card.email, phone: card.phone, showEmail: card.showEmail, showPhone: card.showPhone,
    sourceName: card.contactId ? [card.firstName, card.lastName].filter(Boolean).join(" ") : undefined,
  };
}

function cardName(card: Card, t: Translate) {
  return [card.firstName, card.lastName].filter(Boolean).join(" ") || t("Source contact unavailable");
}

function DraftChooser({ scope, onPick, onCancel, t }: {
  scope: Props; onPick: (person: Person) => void; onCancel: () => void; t: Translate;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0 });
  const [page, setPage] = useState<DraftDirectory | null>(null);
  const [error, setError] = useState("");
  const { departmentId, csrfToken } = scope;
  useEffect(() => {
    const controller = new AbortController();
    setPage(null);
    setError("");
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void request<DraftDirectory>({ departmentId, csrfToken }, "/import-drafts?" + params, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPage(data); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load imported People drafts."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, search]);
  const nextOffset = page?.nextOffset;
  return <section className="module-card" aria-label={t("Choose a private imported draft")}>
    <h4>{t("Choose a private imported draft")}</h4>
    <form className="community-inline-actions" onSubmit={event => {
      event.preventDefault();
      setSearch({ q: query.trim(), offset: 0 });
    }}>
      <label>{t("Search imported drafts")}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <button className="button button-secondary" type="submit">{t("Search")}</button>
      <button className="button button-secondary" type="button" onClick={onCancel}>{t("Cancel")}</button>
    </form>
    {error && <p role="alert">{t(error)}</p>}
    {!page && !error && <p role="status">{t("Loading imported People drafts…")}</p>}
    {page && (page.drafts.length ? <ul>{page.drafts.map(person => <li key={person.contactId}>
      <button type="button" className="button button-secondary" data-no-translate onClick={() => onPick(person)}>
        {person.firstName} {person.lastName}
      </button>
    </li>)}</ul> : <p>{t("No imported drafts found.")}</p>)}
    <div className="community-inline-actions">
      {search.offset > 0 && <button type="button" onClick={() => setSearch({ ...search, offset: Math.max(0, search.offset - 50) })}>{t("Previous page")}</button>}
      {nextOffset != null && <button type="button" onClick={() => setSearch({ ...search, offset: nextOffset })}>{t("Next page")}</button>}
    </div>
  </section>;
}

function CardEditor({ draft, disabled, onEdit, onSubmit, onCancel, onOpenContact, t }: {
  draft: Draft; disabled: boolean; onEdit: (change: Partial<Draft>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void; onOpenContact: (id: string) => void; t: Translate;
}) {
  return <form className="module-card" onSubmit={onSubmit} aria-label={t("Website person card editor")}>
    <fieldset disabled={disabled}>
      <legend>{t(draft.id ? "Edit website person card" : "New website person card")}</legend>
      {draft.contactId ? <div>
        <strong data-no-translate>{draft.sourceName || t("Source contact unavailable")}</strong>{" "}
        <button className="button button-secondary" type="button" onClick={() => onOpenContact(draft.contactId!)}>{t("Open People record")}</button>
      </div> : <>
        <label>{t("First name")}<input required maxLength={80} value={draft.firstName ?? ""} onChange={e => onEdit({ firstName: e.target.value })} /></label>
        <label>{t("Last name")}<input required maxLength={80} value={draft.lastName ?? ""} onChange={e => onEdit({ lastName: e.target.value })} /></label>
        <label>{t("Email")}<input type="email" maxLength={254} value={draft.email ?? ""} onChange={e => onEdit({ email: e.target.value || null })} /></label>
        <label>{t("Phone")}<input type="tel" maxLength={40} value={draft.phone ?? ""} onChange={e => onEdit({ phone: e.target.value || null })} /></label>
      </>}
      <label>{t("Public role title")}<input maxLength={120} value={draft.roleTitle} onChange={e => onEdit({ roleTitle: e.target.value })} /></label>
      <label>{t("Public description")}<textarea maxLength={2000} rows={3} value={draft.description} onChange={e => onEdit({ description: e.target.value })} /></label>
      <label><input type="checkbox" checked={draft.showEmail} onChange={e => onEdit({ showEmail: e.target.checked })} /> {t("Allow email on this card")}</label>
      <label><input type="checkbox" checked={draft.showPhone} onChange={e => onEdit({ showPhone: e.target.checked })} /> {t("Allow phone on this card")}</label>
      <div className="community-inline-actions">
        <button className="button button-primary" type="submit">{t("Save person card")}</button>
        <button className="button button-secondary" type="button" onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </fieldset>
  </form>;
}

function PublicationPanel(props: Props) {
  const { departmentId, csrfToken, language, onOpenContact } = props;
  const t = (message: string) => translateModuleText(message, translations, language);
  const [saved, setSaved] = useState<Publication | null>(null);
  const [page, setPage] = useState<Publication | null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [search, setSearch] = useState({ q: "", offset: 0 });
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [pageReload, setPageReload] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selectSource, setSelectSource] = useState(false);
  const [portraitCardId, setPortraitCardId] = useState<string | null>(null);
  const [tagCardId, setTagCardId] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ card: Card; action: "publish" | "delete" } | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const mutation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void request<Publication>({ departmentId, csrfToken }, "/publication-settings", controller.signal).then(values => {
      if (!controller.signal.aborted) { setSaved(values); setPage(values); }
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load Website People publication settings.");
    });
    return () => controller.abort();
  }, [departmentId, csrfToken, pageReload]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void request<Directory>({ departmentId, csrfToken }, "/cards?" + params, controller.signal).then(data => {
      if (!controller.signal.aborted) setDirectory(data);
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load Website People cards."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, search, reload]);

  useEffect(() => () => mutation.current?.abort(), []);

  async function change<T>(path: string, method: "PUT" | "POST" | "DELETE", body: object, success: (value: T) => void) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const updated = await request<T>({ departmentId, csrfToken }, path, controller.signal, { method, body });
      if (!controller.signal.aborted) success(updated);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof WebsitePeopleError ? reason.message : "Website People request failed.");
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function savePage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!page || !saved) return;
    const { enabled, showEmail, showPhone, showPortraits, showContact } = page;
    void change<Publication>("/publication-settings", "PUT",
      { expectedRevision: saved.revision, title: page.title.trim(), enabled, showEmail, showPhone, showPortraits, showContact }, values => {
        setSaved(values); setPage(values); setStatus("Website People page settings saved.");
      });
  }

  function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const { id, revision, contactId, roleTitle, description, showEmail, showPhone } = draft;
    const fields = {
      contactId,
      firstName: contactId ? null : draft.firstName?.trim() || null,
      lastName: contactId ? null : draft.lastName?.trim() || null,
      roleTitle: roleTitle.trim(), description: description.trim(),
      email: contactId ? null : draft.email?.trim() || null,
      phone: contactId ? null : draft.phone?.trim() || null,
      showEmail, showPhone,
    };
    void change<Card>(id ? "/cards/" + id : "/cards", id ? "PUT" : "POST",
      id ? { ...fields, expectedRevision: revision } : fields, () => {
        setDraft(null);
        setStatus("Person card saved.");
        setReload(count => count + 1);
        if (!saved?.revision && !pageChanged) setPageReload(count => count + 1);
      });
  }

  function changeCard(card: Card, action: CardAction) {
    const cardPath = "/cards/" + card.id;
    const body = { expectedRevision: card.revision, ...(action === "publish" && !card.contactId ? { consentConfirmed: consent } : {}) };
    void change<Card | undefined>(action === "delete" ? cardPath : cardPath + "/" + action, action === "delete" ? "DELETE" : "POST", body, result => {
      setConfirmation(null);
      setConsent(false);
      setStatus(action === "delete" ? "Person card deleted." : action === "publish" ? "Person card published."
        : action === "unpublish" ? "Person card unpublished." : "Person card duplicated as a draft.");
      if (action === "duplicate" && result) setDraft(editCard(result));
      setReload(count => count + 1);
    });
  }

  const pageChanged = Boolean(saved && page && (saved.title !== page.title.trim() || saved.enabled !== page.enabled
    || saved.showEmail !== page.showEmail || saved.showPhone !== page.showPhone || saved.showPortraits !== page.showPortraits || Boolean(saved.showContact) !== Boolean(page.showContact)));
  const nextOffset = directory?.nextOffset;

  return <section aria-label={t("Website People cards")} aria-busy={busy}>
    {error && <><p role="alert">{t(error)}</p><button type="button" disabled={busy} onClick={() => {
      setError(""); setReload(count => count + 1); setPageReload(count => count + 1); setDraft(null); setConfirmation(null);
    }}>{t(staleReload)}</button></>}
    {status && <p role="status">{t(status)}</p>}
    {page && <form onSubmit={savePage}>
      <fieldset disabled={busy}>
        <legend>{t("Public People page settings")}</legend>
        <label>{t("People page title")}<input required maxLength={120} value={page.title} onChange={e => setPage({ ...page, title: e.target.value })} /></label>
        <label><input type="checkbox" checked={page.enabled} onChange={e => setPage({ ...page, enabled: e.target.checked })} /> {t("Publish the People page")}</label>
        <label><input type="checkbox" checked={page.showEmail} onChange={e => setPage({ ...page, showEmail: e.target.checked })} /> {t("Allow email on the People page")}</label>
        <label><input type="checkbox" checked={page.showPhone} onChange={e => setPage({ ...page, showPhone: e.target.checked })} /> {t("Allow phone on the People page")}</label>
        <label><input type="checkbox" checked={Boolean(page.showContact)} onChange={e => setPage({ ...page, showContact: e.target.checked })} /> {t("Enable private Contact buttons for published people")}</label>
        <label><input type="checkbox" checked={page.showPortraits} onChange={e => setPage({ ...page, showPortraits: e.target.checked })} /> {t("Allow portraits on the People page")}</label>
        <button className="button button-primary" type="submit" disabled={!pageChanged || !page.title.trim()}>{t("Save People page settings")}</button>
      </fieldset>
      {saved?.enabled && saved.pageId && <a href={publicationRoute + saved.pageId} target="_blank" rel="noopener noreferrer">{t("Open People page")}</a>}
    </form>}

    <div className="community-inline-actions">
      <button className="button button-secondary" type="button" disabled={busy || Boolean(draft) || selectSource}
        onClick={() => setDraft(emptyDraft)}>{t("Create standalone card")}</button>
      <button className="button button-secondary" type="button" disabled={busy || Boolean(draft) || selectSource}
        onClick={() => setSelectSource(true)}>{t("Create card from imported draft")}</button>
    </div>
    {selectSource && <DraftChooser scope={props} onCancel={() => setSelectSource(false)} t={t} onPick={person => {
      setSelectSource(false);
      setDraft({ ...emptyDraft, contactId: person.contactId, firstName: null, lastName: null, sourceName: person.firstName + " " + person.lastName });
    }} />}
    {draft && <CardEditor draft={draft} disabled={busy} t={t} onOpenContact={onOpenContact}
      onEdit={changes => setDraft(current => current && ({ ...current, ...changes }))}
      onSubmit={saveCard} onCancel={() => { setDraft(null); setError(""); }} />}

    <form className="community-inline-actions" onSubmit={event => {
      event.preventDefault(); setSearch({ q: query.trim(), offset: 0 });
    }}>
      <label>{t("Search person cards")}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <button className="button button-secondary" type="submit">{t("Search")}</button>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => setReload(count => count + 1)}>{t("Refresh cards")}</button>
    </form>
    {directory?.cards.length ? <ul>
      {directory.cards.map(card => <li key={card.id}>
        <strong data-no-translate>{cardName(card, t)}</strong>{" · "}
        <span>{t(card.publishedAt
          ? (card.contactId && (!card.sourceEligible || !card.websiteConsent) ? "Publication hidden" : "Published") : "Draft")}</span>
        {card.contactId && !card.sourceEligible && <> · {t("Source contact unavailable")}</>}
        {card.contactId && card.sourceEligible && !card.websiteConsent && <> · {t("Website consent required")}</>}
        <div className="community-inline-actions">
          <button type="button" disabled={busy || Boolean(draft)} onClick={() => setDraft(editCard(card))}>{t("Edit card")}</button>
          <button type="button" disabled={busy || Boolean(draft)} onClick={() => setPortraitCardId(card.id)}>{t("Manage website portrait")}</button>
          <button type="button" disabled={busy || Boolean(draft)} onClick={() => setTagCardId(card.id)}>{t("Manage person card tags")}</button>
          {card.publishedAt ? <button type="button" disabled={busy} onClick={() => changeCard(card, "unpublish")}>{t("Unpublish card")}</button>
            : <button type="button" disabled={busy || Boolean(card.contactId && !card.sourceEligible)} onClick={() => {
              setConsent(false); setConfirmation({ card, action: "publish" });
            }}>{t("Publish card")}</button>}
          <button type="button" disabled={busy || Boolean(draft) || Boolean(card.contactId && !card.sourceEligible)}
            onClick={() => changeCard(card, "duplicate")}>{t("Duplicate card")}</button>
          <button type="button" disabled={busy} onClick={() => setConfirmation({ card, action: "delete" })}>{t("Delete card")}</button>
        </div>
        {portraitCardId === card.id && <WebsitePeoplePortrait key={card.id} cardId={card.id} departmentId={departmentId}
          csrfToken={csrfToken} language={language} onClose={() => setPortraitCardId(null)} onChange={() => setReload(count => count + 1)} />}
        {tagCardId === card.id && <WebsitePeopleCardTags key={card.id} cardId={card.id} departmentId={departmentId}
          csrfToken={csrfToken} language={language} onClose={() => setTagCardId(null)} onChange={() => setReload(count => count + 1)} />}
      </li>)}
    </ul> : <p>{t(directory ? "No person cards found." : "Loading person cards…")}</p>}
    {confirmation && <section className="module-card" aria-label={t("Confirm person card action")}>
      <h4>{t(confirmation.action === "publish" ? "Publish person card" : "Delete person card")}</h4>
      <p data-no-translate>{cardName(confirmation.card, t)}</p>
      {confirmation.action === "publish" && !confirmation.card.contactId && <label>
        <input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />{" "}
        {t("This person gave permission to publish the selected details.")}
      </label>}
      {confirmation.action === "publish" && confirmation.card.contactId && !confirmation.card.websiteConsent && <p>
        {t("Record granted consent for Website publication on the linked People record.")}{" "}
        <button className="button button-secondary" type="button" onClick={() => {
          const contactId = confirmation.card.contactId;
          setConfirmation(null);
          if (contactId) onOpenContact(contactId);
        }}>{t("Open People record")}</button>
      </p>}
      <div className="community-inline-actions">
        <button className="button button-primary" type="button" disabled={busy || (confirmation.action === "publish"
          && (confirmation.card.contactId ? !confirmation.card.websiteConsent : !consent))}
          onClick={() => changeCard(confirmation.card, confirmation.action)}>{t("Confirm")}</button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setConfirmation(null)}>{t("Cancel")}</button>
      </div>
    </section>}
    <div className="community-inline-actions">
      {search.offset > 0 && <button type="button" onClick={() => setSearch({ ...search, offset: Math.max(0, search.offset - 50) })}>{t("Previous page")}</button>}
      {nextOffset != null && <button type="button" onClick={() => setSearch({ ...search, offset: nextOffset })}>{t("Next page")}</button>}
    </div>
  </section>;
}

export function WebsitePeopleCards(props: Props) {
  return <WebsitePeopleCardsLocation key={props.departmentId} {...props} />;
}

function WebsitePeopleCardsLocation(props: Props) {
  const [started, setStarted] = useState(false);
  return <details className="group-tag-controls website-people-import" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{translateModuleText("Website People cards", translations, props.language)}</summary>
    {started && <PublicationPanel {...props} />}
  </details>;
}
