import { useEffect, useRef, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { consentPolicyChangedEvent } from "./ConsentPolicySettings";
import { consentText } from "./consent-copy";
import { LegalMarkdown } from "./LegalMarkdown";
import { subscribeRealtime } from "./realtime";
import "./privacy-settings.css";

type Subject = { userId: string | null; contactId: string | null; displayName: string; kind: "self" | "guardian" };
const subjectKey = (subject: Subject) => subject.contactId ?? subject.userId ?? "";

type Prompt = { revision: number; minimumAge: number; noticeText: string; selfText: string; guardianText: string; subjects: Subject[] };

export function PrivacyConsentPrompt({ accountId, departmentId, language, refreshCsrfToken }: {
  accountId: string;
  departmentId: string;
  language: UserLanguage;
  refreshCsrfToken: () => Promise<string>;
}) {
  const t = consentText(language);
  const scope = accountId + ":" + departmentId;
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const [snapshot, setSnapshot] = useState<{ scope: string; prompt: Prompt } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [recorded, setRecorded] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const pendingRequest = useRef<AbortController | null>(null);
  const prompt = snapshot?.scope === scope ? snapshot.prompt : null;

  useEffect(() => {
    const controller = new AbortController();
    pendingRequest.current?.abort();
    pendingRequest.current = controller;
    setSnapshot(null);
    setSelected([]);
    setCollapsed(false);
    setBusyUser(null);
    setError("");
    setRecorded(false);
    if (!departmentId) return;
    void fetch("/api/privacy-consent/prompt", {
      cache: "no-store", signal: controller.signal, headers: { "x-department-id": departmentId },
    }).then(async response => {
      if (!response.ok) throw new Error("load");
      const result = await response.json() as Prompt;
      if (!controller.signal.aborted) setSnapshot({ scope, prompt: result });
    }).catch(() => {
      if (!controller.signal.aborted) setError("load");
    });
    return () => { controller.abort(); pendingRequest.current?.abort(); };
  }, [scope, departmentId, loadVersion]);

  useEffect(() => {
    function reload() { setLoadVersion(value => value + 1); }
    window.addEventListener(consentPolicyChangedEvent, reload);
    const unsubscribe = subscribeRealtime("privacy-consent:guardians-changed", reload);
    return () => { window.removeEventListener(consentPolicyChangedEvent, reload); unsubscribe(); };
  }, []);

  async function accept(subject: Subject) {
    if (!prompt || !selected.includes(subjectKey(subject)) || busyUser) return;
    const controller = new AbortController();
    pendingRequest.current?.abort();
    pendingRequest.current = controller;
    setBusyUser(subjectKey(subject));
    setError("");
    setRecorded(false);
    try {
      const csrfToken = await refreshCsrfToken();
      if (controller.signal.aborted || activeScope.current !== scope) return;
      const response = await fetch("/api/privacy-consent/prompt", {
        method: "POST", signal: controller.signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ userId: subject.userId, contactId: subject.contactId, kind: subject.kind, consentRevision: prompt.revision, consentAccepted: true }),
      });
      if (!response.ok) throw new Error("accept");
      const result = await response.json() as Prompt;
      if (!controller.signal.aborted && activeScope.current === scope) {
        setSnapshot({ scope, prompt: result });
        setSelected(current => result.revision === prompt.revision ? current.filter(id => id !== subjectKey(subject) && result.subjects.some(candidate => subjectKey(candidate) === id)) : []);
        setRecorded(true);
      }
    } catch {
      if (!controller.signal.aborted && activeScope.current === scope) { setError("accept"); setSelected([]); }
    } finally { if (activeScope.current === scope) setBusyUser(null); }
  }

  if (!prompt?.subjects.length && !recorded) {
    if (error === "load") return <aside className="privacy-consent-banner"><p role="status">{t.promptError}</p><button type="button" className="button button-secondary" onClick={() => setLoadVersion(value => value + 1)}>{t.reload}</button></aside>;
    return null;
  }

  return <aside className="privacy-consent-banner" aria-labelledby="privacy-consent-prompt-title">
    <div className="privacy-consent-banner-heading">
      <h2 id="privacy-consent-prompt-title">{t.bannerTitle}</h2>
      {prompt && prompt.subjects.length > 0 && <button className="button button-secondary" type="button" disabled={busyUser !== null} onClick={() => setCollapsed(value => !value)}>{collapsed ? t.reopen : t.later}</button>}
    </div>
    {recorded && <p role="status">{t.recorded}</p>}
    {prompt && !collapsed && prompt.subjects.length > 0 && <>
      <p>{t.bannerHelp}</p>
      <p className="privacy-revision">{t.revision} {prompt.revision}</p>
      {error && <div role="alert"><p>{t.acceptError}</p><button className="button button-secondary" type="button" onClick={() => setLoadVersion(value => value + 1)}>{t.reload}</button></div>}
      <div className="privacy-document"><LegalMarkdown text={prompt.noticeText} /></div>
      <div className="privacy-consent-subjects">
        {prompt.subjects.map(subject => <section key={subjectKey(subject)} className="privacy-consent-subject">
          <h3>{subject.kind === "self" ? t.own : t.child} · {subject.displayName}</h3>
          <div className="privacy-document"><LegalMarkdown text={subject.kind === "self" ? prompt.selfText : prompt.guardianText} /></div>
          <label className="privacy-toggle"><input type="checkbox" disabled={busyUser !== null || !!error} checked={selected.includes(subjectKey(subject))} onChange={event => setSelected(current => event.target.checked ? [...current, subjectKey(subject)] : current.filter(id => id !== subjectKey(subject)))} />{subject.kind === "self" ? t.agree : t.guardianAgree}</label>
          <button className="button button-primary" type="button" disabled={busyUser !== null || !!error || !selected.includes(subjectKey(subject))} onClick={() => void accept(subject)}>{busyUser === subjectKey(subject) ? t.accepting : t.accept}</button>
        </section>)}
      </div>
    </>}
    {recorded && !prompt?.subjects.length && <button className="button button-secondary" type="button" onClick={() => setRecorded(false)}>{t.later}</button>}
  </aside>;
}
