import { useEffect, useRef, useState } from "react";
import type { SiteUser, UserLanguage } from "@smart-church/contracts";
import { mfaFailureKey } from "./MfaPresentation";
import { mfaText, type MfaKey } from "./mfa-copy";

export type MfaUserFilter = "all" | "enabled" | "required" | "pending";
export type AdminMfaStatus = { enabled: boolean; required: boolean; directRequired: boolean; groupRequired: boolean; personRequired: boolean; recoveryCodeCount: number; available: boolean; revision: number };

export function matchesMfaUserFilter(user: SiteUser, filter: MfaUserFilter) {
  if (filter === "all") return true;
  if (user.isServiceUser) return false;
  if (filter === "enabled") return user.mfaEnabled === true;
  if (filter === "required") return user.mfaRequired === true;
  return user.mfaRequired === true && user.mfaEnabled !== true;
}

function hasDirectRequirement(user: SiteUser) {
  return user.mfaDirectRequired ?? Boolean(user.mfaRequired && !user.mfaGroupRequired && !user.mfaPersonRequired);
}

export function mfaUserStatus(user: SiteUser, language: UserLanguage) {
  const status = mfaText(language, user.mfaRequired
    ? user.mfaEnabled ? "adminRequiredEnabled" : "adminPending"
    : user.mfaEnabled ? "enabled" : "disabled");
  const sources = [
    hasDirectRequirement(user) ? mfaText(language, "directRequirement") : null,
    user.mfaGroupRequired ? mfaText(language, "groupRequirement") : null,
    user.mfaPersonRequired ? mfaText(language, "personRequirement") : null,
  ].filter(Boolean);
  return [status, ...sources].join(" · ");
}

export function MfaAdminSettings({ user, language, actorMfaEnabled, canManageRequirement, canReset, refreshCsrfToken, onChanged }: {
  user: SiteUser;
  language: UserLanguage;
  actorMfaEnabled: boolean;
  canManageRequirement: boolean;
  canReset: boolean;
  refreshCsrfToken: () => Promise<string>;
  onChanged: (status: AdminMfaStatus, action: "requirement" | "reset") => void;
}) {
  const t = (key: MfaKey) => mfaText(language, key);
  const [required, setRequired] = useState(hasDirectRequirement(user));
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MfaKey | null>(null);
  const [notice, setNotice] = useState<MfaKey | null>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const revision = user.mfaRevision;
  const canMutate = typeof revision === "number" && Number.isInteger(revision) && revision >= 0;

  useEffect(() => { setRequired(hasDirectRequirement(user)); }, [user.mfaDirectRequired, user.mfaRequired, user.mfaGroupRequired, user.mfaPersonRequired, user.mfaRevision]);
  useEffect(() => () => pending.current?.abort(), []);

  async function update(action: "requirement" | "reset", body: object) {
    if (!canMutate || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const csrfToken = await refreshCsrfToken();
      if (controller.signal.aborted) return;
      const response = await fetch("/api/users/" + encodeURIComponent(user.id) + (action === "requirement" ? "/mfa-required" : "/mfa-reset"), {
        method: action === "requirement" ? "PUT" : "POST",
        cache: "no-store",
        signal: controller.signal,
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ ...body, expectedRevision: revision }),
      });
      const result = await response.json() as AdminMfaStatus & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const failure = mfaFailureKey(result.error, response.status);
        setError(response.status === 409 ? "adminStale" : action === "reset" && failure === "codeInvalid" ? "credentialsInvalid" : failure);
        return;
      }
      setRequired(result.directRequired);
      setResetOpen(false);
      setNotice(action === "reset" ? "adminResetSuccess" : "adminRequirementSaved");
      onChanged(result, action);
    } catch {
      if (!controller.signal.aborted) setError("operationFailed");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function reset() {
    if (!canReset || !user.mfaEnabled || busy || !canMutate) return;
    const password = passwordField.current?.value ?? "";
    const code = codeField.current?.value.trim() ?? "";
    if (!password || (actorMfaEnabled && !code)) { setError("adminConfirmCredentials"); return; }
    if (passwordField.current) passwordField.current.value = "";
    if (codeField.current) codeField.current.value = "";
    void update("reset", { password, ...(actorMfaEnabled && { code }) });
  }

  return <section className="user-access-section mfa-admin-settings" aria-label={t("title")}>
    <div className="user-access-section-heading">
      <h4>{t("title")}</h4>
      <p>{mfaUserStatus(user, language)}</p>
    </div>
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {!canMutate && <p>{t("adminMetadataUnavailable")}</p>}
    {canManageRequirement && canMutate && <fieldset disabled={busy}>
      <label className="mfa-admin-check"><input type="checkbox" checked={required} onChange={event => { setRequired(event.target.checked); setError(null); setNotice(null); }} />{t("adminDirectRequire")}</label>
      <p>{t("adminRequirementHelp")}</p>
      {(user.mfaGroupRequired || user.mfaPersonRequired) && <p>{t("derivedRequirementHelp")}</p>}
      {required && !hasDirectRequirement(user) && user.apiKeyEnabled && <p>{t("adminApiKeyRevocation")}</p>}
      <button type="button" className="button button-secondary" disabled={busy || required === hasDirectRequirement(user)}
        onClick={() => void update("requirement", { required })}>{t("adminSaveRequirement")}</button>
    </fieldset>}
    {canReset && user.mfaEnabled && canMutate && <div>
      {!resetOpen ? <button type="button" className="button button-secondary" disabled={busy} onClick={() => { setResetOpen(true); setNotice(null); setError(null); }}>{t("adminReset")}</button>
        : <fieldset className="mfa-admin-reset" disabled={busy} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); reset(); } }}>
          <p>{t("adminResetHelp")}</p>
          {user.apiKeyEnabled && <p>{t("adminApiKeyRevocation")}</p>}
          <label>{t("password")}<input ref={passwordField} type="password" maxLength={128} autoComplete="current-password" /></label>
          {actorMfaEnabled && <label>{t("verificationCode")}<input ref={codeField} type="text" maxLength={64} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} /></label>}
          <div className="mfa-settings-actions">
            <button type="button" className="button button-primary" disabled={busy} onClick={reset}>{busy ? t("working") : t("adminConfirmReset")}</button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => { setResetOpen(false); setError(null); }}>{t("cancel")}</button>
          </div>
        </fieldset>}
    </div>}
  </section>;
}
