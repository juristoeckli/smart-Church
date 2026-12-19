import { useEffect, useRef, useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import type { UserLanguage } from "@smart-church/contracts";
import { MfaCodeField, MfaEnrollmentDetails, MfaRecoveryCodes, mfaFailureKey, type MfaEnrollment } from "./MfaPresentation";
import { mfaText, type MfaKey } from "./mfa-copy";

type MfaMetadata = { enabled: boolean; required: boolean; directRequired: boolean; groupRequired: boolean; personRequired: boolean; recoveryCodeCount: number; available: boolean };
type MfaResult = MfaMetadata & { csrfToken?: string; recoveryCodes?: string[] };
type Action = "setup" | "enable" | "disable" | "recovery-codes";
type Mode = "setup" | "enrollment" | "disable" | "recovery-codes" | null;
const base = "/api/auth/mfa";

class MfaRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function MfaSettings({ language, personalApiAccess, refreshCsrfToken, onSessionChanged }: {
  language: UserLanguage;
  personalApiAccess: boolean;
  refreshCsrfToken: () => Promise<string>;
  onSessionChanged: (csrfToken: string, status: MfaMetadata) => void;
}) {
  const t = (key: MfaKey) => mfaText(language, key);
  const [metadata, setMetadata] = useState<MfaMetadata | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MfaKey | null>(null);
  const [notice, setNotice] = useState<MfaKey | null>(null);
  const [reload, setReload] = useState(0);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    setMetadata(null);
    void fetch(base, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error(t("loadFailed"));
      return await response.json() as MfaMetadata;
    }).then(result => {
      if (!controller.signal.aborted) setMetadata(result);
    }).catch(() => { if (!controller.signal.aborted) setError("loadFailed"); });
    return () => controller.abort();
  }, [reload]);
  useEffect(() => () => pending.current?.abort(), []);

  function clearMode() {
    setMode(null);
    setEnrollment(null);
    setError(null);
  }

  function chooseMode(next: Exclude<Mode, "enrollment" | null>) {
    setEnrollment(null);
    setCodes(null);
    setNotice(null);
    setError(null);
    setMode(next);
  }

  async function command<Result>(action: Action, body: object, complete: (result: Result) => void) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const csrfToken = await refreshCsrfToken();
      if (controller.signal.aborted) return;
      const response = await fetch(base + "/" + action, {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken }, body: JSON.stringify(body),
      });
      const result = await response.json() as Result & { error?: string };
      if (!response.ok) throw new MfaRequestError(response.status, result.error ?? "");
      if (!controller.signal.aborted) complete(result);
    } catch (reason) {
      if (!controller.signal.aborted) {
        const failure = reason instanceof MfaRequestError ? mfaFailureKey(reason.message, reason.status) : "operationFailed";
        if (failure === "expired" || failure === "settingsChanged") clearMode();
        setError(failure === "codeInvalid"
          ? action === "setup" ? "invalidPassword" : action === "enable" ? "setupCodeInvalid" : "credentialsInvalid"
          : failure);
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function applyMetadata(result: MfaResult, nextNotice: MfaKey) {
    if (result.csrfToken) onSessionChanged(result.csrfToken, result);
    setMetadata({ enabled: result.enabled, required: result.required, directRequired: result.directRequired, groupRequired: result.groupRequired, personRequired: result.personRequired, recoveryCodeCount: result.recoveryCodeCount, available: result.available });
    setEnrollment(null);
    setMode(null);
    setNotice(nextNotice);
    if (result.recoveryCodes?.length) setCodes(result.recoveryCodes);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !metadata?.available) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password") ?? "");
    const code = String(values.get("code") ?? "").trim();
    form.reset();
    if (mode === "setup") {
      await command<MfaEnrollment>("setup", { password }, result => {
        setEnrollment(result);
        setMode("enrollment");
      });
    } else if (mode === "enrollment" && enrollment) {
      if (Date.now() >= new Date(enrollment.expiresAt).getTime()) { clearMode(); setError("expired"); return; }
      await command<MfaResult>("enable", { token: enrollment.token, code }, result => applyMetadata(result, "enableSuccess"));
    } else if (mode === "disable" && metadata.enabled && !metadata.required) {
      await command<MfaResult>("disable", { password, code }, result => applyMetadata(result, "disableSuccess"));
    } else if (mode === "recovery-codes" && metadata.enabled) {
      await command<MfaResult>("recovery-codes", { password, code }, result => applyMetadata(result, "regenerateSuccess"));
    }
  }

  const formHelp = mode === "setup" ? "passwordHelp" : mode === "disable" ? "disableHelp" : "regenerateHelp";

  return <section className="my-settings-section mfa-settings-section" aria-labelledby="mfa-settings-title">
    <div>
      <h3 id="mfa-settings-title"><ShieldCheck size={16} /> {t("title")}</h3>
      <p>{t("description")}</p>
      {metadata?.required && <p>{t("required")}</p>}
      {metadata?.directRequired && <p>{t("directRequirement")}</p>}
      {metadata?.groupRequired && <p>{t("groupRequirement")}</p>}
      {metadata?.personRequired && <p>{t("personRequirement")}</p>}
      {personalApiAccess && (mode === "setup" || mode === "enrollment") && <p>{t("personalApiKeyRevocation")}</p>}
    </div>
    <div className="mfa-settings-main">
      {error && <p role="alert">{t(error)}</p>}
      {error === "settingsChanged" && <button type="button" className="button button-secondary" onClick={() => { clearMode(); setReload(value => value + 1); }}>{t("reload")}</button>}
      {notice && <p role="status">{t(notice)}</p>}
      {!metadata ? <>
        {!error && <p role="status">{t("loading")}</p>}
        {error && <button className="button button-secondary" type="button" onClick={() => setReload(value => value + 1)}>{t("reload")}</button>}
      </> : <>
        <strong>{t(metadata.enabled ? "enabled" : "disabled")}</strong>
        {metadata.enabled && <p>{t("remaining").replace("{count}", String(metadata.recoveryCodeCount))}</p>}
        {!metadata.available ? <p>{t("unavailable")}</p> : codes ? <MfaRecoveryCodes codes={codes} language={language} onDone={() => setCodes(null)} /> : mode ? <form className="mfa-settings-form" onSubmit={event => void submit(event)}>
          {mode === "enrollment" && enrollment ? <>
            <MfaEnrollmentDetails enrollment={enrollment} language={language} />
            <MfaCodeField key="enrollment-code" language={language} enrollment disabled={busy} />
          </> : <>
            <p>{t(formHelp)}</p>
            <label>{t("password")}<input name="password" type="password" autoComplete="current-password" required maxLength={128} disabled={busy} autoFocus /></label>
            {mode !== "setup" && <MfaCodeField language={language} disabled={busy} autoFocus={false} />}
          </>}
          <div className="mfa-settings-actions">
            <button type="submit" className="button button-primary" disabled={busy}>{busy ? t("working") : t(mode === "setup" ? "continue" : mode === "enrollment" ? "enable" : mode === "disable" ? "disable" : "regenerate")}</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={clearMode}>{t("cancel")}</button>
          </div>
        </form> : <div className="mfa-settings-actions">
          {metadata.enabled ? <>
            <button type="button" className="button button-secondary" disabled={busy || metadata.required} onClick={() => chooseMode("disable")}>{t("disable")}</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => chooseMode("recovery-codes")}>{t("regenerate")}</button>
          </> : <button type="button" className="button button-primary" disabled={busy} onClick={() => chooseMode("setup")}>{t("setup")}</button>}
        </div>}
      </>}
    </div>
  </section>;
}
