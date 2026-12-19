import { useEffect, useState, type FormEvent } from "react";
import { getActiveLanguage, translate } from "./i18n";

const labels = {
  en: { title: "RSS news", edit: "Edit feeds", add: "Add feed", cancel: "Cancel", hint: "Use up to four public HTTPS RSS or Atom feeds. Do not include passwords or access tokens.", error: "News unavailable", failed: "Could not save feeds. Check the addresses.", empty: "No articles", loading: "Loading news…" },
  de: { title: "RSS-Nachrichten", edit: "Feeds bearbeiten", add: "Feed hinzufügen", cancel: "Abbrechen", hint: "Bis zu vier öffentliche HTTPS-Feeds (RSS oder Atom) ohne Passwörter oder Zugriffstoken.", error: "Nachrichten nicht verfügbar", failed: "Feeds konnten nicht gespeichert werden. Bitte Adressen prüfen.", empty: "Keine Beiträge", loading: "Nachrichten werden geladen…" },
  fr: { title: "Actualités RSS", edit: "Modifier les flux", add: "Ajouter un flux", cancel: "Annuler", hint: "Utilisez jusqu’à quatre flux RSS ou Atom HTTPS publics sans mot de passe ni jeton d’accès.", error: "Actualités indisponibles", failed: "Impossible d’enregistrer les flux. Vérifiez les adresses.", empty: "Aucun article", loading: "Chargement des actualités…" },
  it: { title: "Notizie RSS", edit: "Modifica feed", add: "Aggiungi feed", cancel: "Annulla", hint: "Usa fino a quattro feed RSS o Atom HTTPS pubblici senza password o token di accesso.", error: "Notizie non disponibili", failed: "Impossibile salvare i feed. Verifica gli indirizzi.", empty: "Nessun articolo", loading: "Caricamento delle notizie…" },
};
export function rssTitle(): string { return labels[getActiveLanguage()].title; }

type Source = { label: string; url: string };
type Feed = { label: string; items: { title: string; url: string }[]; unavailable: boolean };
type Props = { departmentId: string; csrfToken: string; canEdit: boolean };
const welcome = "/api/modules/notifications/home-welcome";

function safeLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

export function HomeRss(props: Props) {
  return <LocationNews key={JSON.stringify([props.departmentId, props.canEdit])} {...props} />;
}

function LocationNews({ departmentId, csrfToken, canEdit }: Props) {
  const t = labels[getActiveLanguage()];
  const [sources, setSources] = useState<Source[]>();
  const [draft, setDraft] = useState<Source[]>();
  const [feeds, setFeeds] = useState<Feed[]>();
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load<T>(path: string, apply: (data: T[]) => void) {
      try {
        const response = await fetch(path, { signal: controller.signal, headers: { "x-department-id": departmentId }, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.feeds)) throw new Error();
        if (!controller.signal.aborted) apply(data.feeds);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    }
    if (canEdit) void load<Source>(welcome, setSources);
    void load<Feed>("/api/modules/notifications/home-rss", setFeeds);
    return () => controller.abort();
  }, [departmentId, canEdit, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !canEdit || saving) return;
    setFailed(false);
    setSaving(true);
    try {
      if (draft.some(source => !source.label.trim() || !safeLink(source.url))) throw new Error();
      const response = await fetch(welcome, {
        method: "PUT", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ feeds: draft }),
      });
      if (!response.ok) throw new Error();
      setDraft(undefined);
      setFeeds(undefined);
      setSources(undefined);
      setLoadError(false);
      setRevision(value => value + 1);
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  if (!canEdit && !loadError && !feeds?.length) return null;
  return <section className="directory-card community-upcoming-card" aria-label={t.title}>
    <div className="directory-heading">
      <h2>{t.title}</h2>
      {canEdit && sources && <button type="button" className="button button-secondary" disabled={saving} aria-expanded={!!draft}
        onClick={() => { setDraft(draft ? undefined : sources); setFailed(false); }}>{draft ? t.cancel : t.edit}</button>}
    </div>
    {loadError ? <p role="alert">{t.error}</p> : !feeds && <p role="status">{t.loading}</p>}
    {canEdit && draft && <form className="home-welcome-form" aria-label={t.edit} onSubmit={save}>
      <p>{t.hint}</p>
      {draft.map((source, i) => <fieldset key={i} disabled={saving}>
        <legend>RSS / Atom {i + 1}</legend>
        <label>{translate("overview.homeLinkLabel")}<input required maxLength={80} value={source.label}
          onChange={event => setDraft(draft.map((entry, j) => i === j ? { ...entry, label: event.target.value } : entry))} /></label>
        <label>HTTPS URL<input required type="url" maxLength={2048} placeholder="https://example.org/feed.xml" value={source.url}
          onChange={event => setDraft(draft.map((entry, j) => i === j ? { ...entry, url: event.target.value } : entry))} /></label>
        <button type="button" className="button button-secondary" onClick={() => setDraft(draft.filter((_, j) => i !== j))}>{translate("events.remove")}</button>
      </fieldset>)}
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={saving || draft.length >= 4}
          onClick={() => setDraft([...draft, { label: "", url: "" }])}>{t.add}</button>
        <button className="button button-primary" disabled={saving}>{translate(saving ? "events.saving" : "events.saveChanges")}</button>
      </div>
      {failed && <p role="alert">{t.failed}</p>}
    </form>}
    {feeds?.length === 0 && !draft && <p>{t.hint}</p>}
    {feeds?.map((feed, index) => {
      const items = feed.items.filter(item => safeLink(item.url));
      return <div key={index} style={{ overflowWrap: "anywhere" }}>
        <h3 data-no-translate>{feed.label}</h3>
        {feed.unavailable ? <p role="status">{t.error}</p> : !items.length ? <p>{t.empty}</p> :
          <ul>{items.map(({ title, url }, i) => <li key={i}><a data-no-translate href={url} target="_blank" rel="noopener noreferrer">{title}</a></li>)}</ul>}
      </div>;
    })}
  </section>;
}
