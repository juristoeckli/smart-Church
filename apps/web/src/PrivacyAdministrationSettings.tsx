import { useEffect, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { LegalMarkdown } from "./LegalMarkdown";
import { ConsentPolicySettings } from "./ConsentPolicySettings";
import { ConsentMethodSettings } from "./ConsentMethodSettings";
import { PrivacyNoticeSettings } from "./PrivacyNoticeSettings";
import { privacyText } from "./privacy-copy";
import "./privacy-settings.css";

type LegalKind = "privacy" | "imprint";
type LegalMode = "default" | "custom" | "external" | "hidden";
type LegalDocument = { kind: LegalKind; revision: number; mode: LegalMode; text: string; externalUrl: string; updatedAt: string | null };
type ConfidentialityDocument = { enabled: boolean; revision: number; text: string; updatedAt: string | null };
type Feedback = { message: string; error: boolean };

async function getSettings<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { cache: "no-store", signal });
  if (!response.ok) throw new Error("loadError");
  return response.json() as Promise<T>;
}

async function saveSettings<T>(path: string, body: object, refreshCsrfToken: () => Promise<string>): Promise<T> {
  const csrfToken = await refreshCsrfToken();
  const response = await fetch(path, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
    body: JSON.stringify(body),
  });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || "saveError");
  return result;
}

function FeedbackMessage({ feedback }: { feedback: Feedback | null }) {
  return feedback && <p className={`user-access-feedback ${feedback.error ? "user-access-feedback-error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>;
}

function Revision({ revision, updatedAt, language }: { revision: number; updatedAt: string | null; language: UserLanguage }) {
  const labels = privacyText(language);
  return <p className="privacy-revision">{labels.revision} {revision}{updatedAt && " · " + labels.updated + " " + new Date(updatedAt).toLocaleString(language)}</p>;
}

function LegalDocumentEditor({ document, language, refreshCsrfToken, onReload }: {
  document: LegalDocument;
  onReload: () => void;
  language: UserLanguage;
  refreshCsrfToken: () => Promise<string>;
}) {
  const labels = privacyText(language);
  const [saved, setSaved] = useState(document);
  const [draft, setDraft] = useState(document);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = draft.mode !== saved.mode || (draft.mode === "custom" && draft.text !== saved.text) || (draft.mode === "external" && draft.externalUrl !== saved.externalUrl);
  const heading = labels[document.kind];
  const modes: LegalMode[] = document.kind === "imprint" ? ["default", "custom", "external", "hidden"] : ["default", "custom", "external"];

  function update(change: Partial<LegalDocument>) {
    setDraft(current => ({ ...current, ...change }));
    setFeedback(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const result = await saveSettings<LegalDocument>("/api/admin/legal-documents/" + document.kind, {
        expectedRevision: saved.revision,
        mode: draft.mode,
        text: draft.text,
        externalUrl: draft.externalUrl,
      }, refreshCsrfToken);
      setSaved(result);
      setDraft(result);
      setFeedback({ message: labels.saved, error: false });
    } catch (error) {
      setFeedback({ message: error instanceof Error && error.message !== "saveError" ? error.message : labels.saveError, error: true });
    } finally {
      setSaving(false);
    }
  }

  return <form className="server-legal-contact-settings privacy-editor" onSubmit={event => void save(event)}>
    <div className="server-admin-panel-heading"><h3>{heading}</h3><p>{labels.publicHelp}</p></div>
    <Revision revision={saved.revision} updatedAt={saved.updatedAt} language={language} />
    <label>{labels.display}<select value={draft.mode} disabled={saving} onChange={event => update({ mode: event.target.value as LegalMode })}>{modes.map(mode => <option key={mode} value={mode}>{labels[mode]}</option>)}</select></label>
    {draft.mode === "default" && <p>{document.kind === "privacy" ? labels.defaultPrivacy : labels.defaultImprint}</p>}
    {draft.mode === "hidden" && <p>{labels.hiddenImprint}</p>}
    {draft.mode === "custom" && <><label>{labels.content}<textarea rows={10} required maxLength={20000} disabled={saving} value={draft.text} onChange={event => update({ text: event.target.value })} /></label><details><summary>{labels.preview}</summary><div className="privacy-document"><LegalMarkdown text={draft.text} /></div></details></>}
    {draft.mode === "external" && <label>{labels.externalUrl}<input type="url" required pattern="https://.+" maxLength={2048} disabled={saving} value={draft.externalUrl ?? ""} onChange={event => update({ externalUrl: event.target.value })} /></label>}
    <FeedbackMessage feedback={feedback} />
    <div className="privacy-actions"><button className="button button-primary" type="submit" disabled={saving || !changed}>{saving ? labels.saving : labels.save}</button>{feedback?.error && <button className="button button-secondary" disabled={saving} type="button" onClick={onReload}>{labels.retry}</button>}{saved.mode !== "hidden" && <a className="button button-secondary" href={document.kind === "privacy" ? "/privacy-policy" : "/imprint"} target="_blank" rel="noopener noreferrer">{labels.open}</a>}</div>
  </form>;
}

function ConfidentialityEditor({ document, language, refreshCsrfToken, onPolicyChanged, onReload }: {
  document: ConfidentialityDocument;
  onReload: () => void;
  language: UserLanguage;
  refreshCsrfToken: () => Promise<string>;
  onPolicyChanged: () => Promise<unknown>;
}) {
  const labels = privacyText(language);
  const [saved, setSaved] = useState(document);
  const [draft, setDraft] = useState(document);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = draft.enabled !== saved.enabled || draft.text !== saved.text;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const result = await saveSettings<ConfidentialityDocument>("/api/admin/confidentiality", {
        expectedRevision: saved.revision, enabled: draft.enabled, text: draft.text,
      }, refreshCsrfToken);
      setSaved(result);
      setDraft(result);
      setFeedback({ message: labels.saved, error: false });
      await onPolicyChanged();
    } catch (error) {
      setFeedback({ message: error instanceof Error && error.message !== "saveError" ? error.message : labels.saveError, error: true });
    } finally {
      setSaving(false);
    }
  }

  return <form className="server-legal-contact-settings privacy-editor" onSubmit={event => void save(event)}>
    <div className="server-admin-panel-heading"><h3>{labels.confidentiality}</h3><p>{labels.confidentialityHelp}</p></div>
    <Revision revision={saved.revision} updatedAt={saved.updatedAt} language={language} />
    <label className="privacy-toggle"><input type="checkbox" disabled={saving} checked={draft.enabled} onChange={event => { setDraft(current => ({ ...current, enabled: event.target.checked })); setFeedback(null); }} />{labels.enabled}</label>
    <label>{labels.document}<textarea required={draft.enabled} maxLength={20000} rows={10} disabled={saving} value={draft.text} onChange={event => { setDraft(current => ({ ...current, text: event.target.value })); setFeedback(null); }} /></label>
    <details><summary>{labels.preview}</summary><div className="privacy-document"><LegalMarkdown text={draft.text} /></div></details>
    {draft.enabled && changed && <p>{labels.newRevision}</p>}
    <FeedbackMessage feedback={feedback} />
    <div className="privacy-actions"><button className="button button-primary" type="submit" disabled={saving || !changed}>{saving ? labels.saving : labels.save}</button>{feedback?.error && <button className="button button-secondary" disabled={saving} type="button" onClick={onReload}>{labels.retry}</button>}</div>
  </form>;
}

export function PrivacyAdministrationSettings({ language, refreshCsrfToken, onPolicyChanged }: {
  language: UserLanguage;
  refreshCsrfToken: () => Promise<string>;
  onPolicyChanged: () => Promise<unknown>;
}) {
  const labels = privacyText(language);
  const [documents, setDocuments] = useState<LegalDocument[] | null>(null);
  const [declaration, setDeclaration] = useState<ConfidentialityDocument | null>(null);
  const [legalError, setLegalError] = useState(false);
  const [declarationError, setDeclarationError] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setDocuments(null);
    setDeclaration(null);
    setLegalError(false);
    setDeclarationError(false);
    void getSettings<{ documents: LegalDocument[] }>("/api/admin/legal-documents", controller.signal).then(result => {
      if (!controller.signal.aborted) setDocuments(result.documents);
    }).catch(() => {
      if (!controller.signal.aborted) setLegalError(true);
    });
    void getSettings<ConfidentialityDocument>("/api/admin/confidentiality", controller.signal).then(result => {
      if (!controller.signal.aborted) setDeclaration(result);
    }).catch(() => {
      if (!controller.signal.aborted) setDeclarationError(true);
    });
    return () => controller.abort();
  }, [loadVersion]);

  return <section className="privacy-settings" aria-labelledby="privacy-settings-title">
    <div className="server-admin-panel-heading"><h2 id="privacy-settings-title">{labels.title}</h2></div>
    {documents ? documents.map(document => <LegalDocumentEditor key={document.kind} document={document} language={language} refreshCsrfToken={refreshCsrfToken} onReload={() => setLoadVersion(value => value + 1)} />) : !legalError && <p role="status">{labels.loading}</p>}
    {declaration ? <ConfidentialityEditor document={declaration} language={language} refreshCsrfToken={refreshCsrfToken} onPolicyChanged={onPolicyChanged} onReload={() => setLoadVersion(value => value + 1)} /> : !declarationError && <p role="status">{labels.loading}</p>}
    <ConsentPolicySettings language={language} refreshCsrfToken={refreshCsrfToken} />
    <ConsentMethodSettings language={language} refreshCsrfToken={refreshCsrfToken} />
    <PrivacyNoticeSettings language={language} refreshCsrfToken={refreshCsrfToken} />
    <PrivacyNoticeSettings peopleMap language={language} refreshCsrfToken={refreshCsrfToken} />
    {(legalError || declarationError) && <><p role="alert">{labels.loadError}</p><button type="button" className="button button-secondary" onClick={() => setLoadVersion(value => value + 1)}>{labels.retry}</button></>}
  </section>;
}
