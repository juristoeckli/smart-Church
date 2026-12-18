import { useEffect, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { LegalMarkdown } from "./LegalMarkdown";
import { consentText } from "./consent-copy";

type Policy = {
  revision: number;
  updatedAt: string | null;
  minimumAge: number;
  manualRequired: boolean;
  apiRequired: boolean;
  publicRequired: boolean;
  promptExisting: boolean;
  noticeText: string;
  selfText: string;
  guardianText: string;
};

const flags = [
  ["manualRequired", "manual"], ["apiRequired", "api"],
  ["publicRequired", "public"], ["promptExisting", "prompt"],
] as const;
const fields = [["noticeText", "notice"], ["selfText", "self"], ["guardianText", "guardian"]] as const;

export const consentPolicyChangedEvent = "smartchurch:privacy-consent-policy-changed";

export function ConsentPolicySettings({ language, refreshCsrfToken }: { language: UserLanguage; refreshCsrfToken: () => Promise<string> }) {
  const t = consentText(language);
  const [saved, setSaved] = useState<Policy | null>(null);
  const [draft, setDraft] = useState<Policy | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadVersion, setLoadVersion] = useState(0);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const changed = JSON.stringify(saved) !== JSON.stringify(draft);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFeedback(null);
    void fetch("/api/admin/privacy-consent", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("load");
      const result = await response.json() as Policy;
      if (!controller.signal.aborted) { setSaved(result); setDraft(result); }
    }).catch(() => {
      if (!controller.signal.aborted) setFeedback({ error: true, message: "load" });
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [loadVersion]);

  function update(change: Partial<Policy>) {
    setDraft(current => current ? { ...current, ...change } : current);
    setFeedback(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !saved) return;
    setSaving(true);
    setFeedback(null);
    try {
      const csrfToken = await refreshCsrfToken();
      const { revision: _revision, updatedAt: _updatedAt, ...settings } = draft;
      const response = await fetch("/api/admin/privacy-consent", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ expectedRevision: saved.revision, ...settings }),
      });
      const result = await response.json() as Policy & { error?: string };
      if (!response.ok) throw new Error(result.error || "save");
      setSaved(result);
      setDraft(result);
      setFeedback({ error: false, message: "saved" });
      window.dispatchEvent(new Event(consentPolicyChangedEvent));
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : "save" });
    } finally { setSaving(false); }
  }

  return <form className="server-legal-contact-settings privacy-editor privacy-consent-settings" onSubmit={event => void save(event)}>
    <div className="server-admin-panel-heading"><h3>{t.title}</h3><p>{t.description}</p></div>
    {loading && <p role="status">{t.loading}</p>}
    {!loading && draft && saved && <>
      <p className="privacy-revision">{t.revision} {saved.revision}{saved.updatedAt && " · " + t.updated + " " + new Date(saved.updatedAt).toLocaleString(language)}</p>
      <label>{t.age}<input type="number" min={0} max={25} step={1} required disabled={saving} value={Number.isNaN(draft.minimumAge) ? "" : draft.minimumAge} onChange={event => update({ minimumAge: event.target.valueAsNumber })} /><small>{t.ageHelp}</small></label>
      {flags.map(([flag,label]) => <label className="privacy-toggle" key={flag}><input type="checkbox" disabled={saving} checked={draft[flag]} onChange={event => update({ [flag]: event.target.checked })} />{t[label]}</label>)}
      {fields.map(([field,label]) => <div className="consent-markdown-field" key={field}><label>{t[label]}<textarea rows={6} maxLength={8000} value={draft[field]} disabled={saving} onChange={event => update({ [field]: event.target.value })} /></label><details><summary>{t.preview}</summary><div className="privacy-document"><LegalMarkdown text={draft[field]} /></div></details></div>)}
    </>}
    {feedback && <p className={`user-access-feedback ${feedback.error ? "user-access-feedback-error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.message === "load" ? t.error : feedback.message === "save" ? t.saveError : feedback.message === "saved" ? t.saved : feedback.message}</p>}
    <div className="privacy-actions">{draft && <button className="button button-primary" type="submit" disabled={loading || saving || !changed}>{saving ? t.saving : t.save}</button>}{feedback?.error && <button className="button button-secondary" type="button" disabled={loading || saving} onClick={() => setLoadVersion(value => value + 1)}>{t.reload}</button>}</div>
  </form>;
}
