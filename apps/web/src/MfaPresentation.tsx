import { useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { mfaText } from "./mfa-copy";
import "./mfa.css";

export type MfaEnrollment = { token: string; secret: string; qrCode: string; expiresAt: string };

export function MfaCodeField({ language, name = "code", enrollment = false, disabled, autoFocus = true }: {
  language: UserLanguage; name?: string; enrollment?: boolean; disabled?: boolean; autoFocus?: boolean;
}) {
  const t = (key: "authenticatorCode" | "verificationCode") => mfaText(language, key);
  return <label>{t(enrollment ? "authenticatorCode" : "verificationCode")}
    <input name={name} type="text" required autoComplete="one-time-code" autoCapitalize="none" spellCheck={false}
      inputMode={enrollment ? "numeric" : "text"} maxLength={enrollment ? 6 : 64} pattern={enrollment ? "[0-9]{6}" : undefined}
      disabled={disabled} autoFocus={autoFocus} />
  </label>;
}

export function MfaEnrollmentDetails({ enrollment, language }: { enrollment: MfaEnrollment; language: UserLanguage }) {
  const [feedback, setFeedback] = useState("");
  const expires = new Date(enrollment.expiresAt);
  const qr = typeof enrollment.qrCode === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(enrollment.qrCode)
    ? enrollment.qrCode : null;
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setFeedback(mfaText(language, "copied"));
    } catch {
      setFeedback(mfaText(language, "copyFailed"));
    }
  }
  return <div className="mfa-enrollment-details">
    <p>{mfaText(language, "scanHelp")}</p>
    {qr && <img className="mfa-qr-code" src={qr} alt={mfaText(language, "qrAlt")} />}
    <label>{mfaText(language, "manualKey")}
      <div className="mfa-copy-row"><input readOnly value={enrollment.secret} autoComplete="off" data-no-translate onFocus={event => event.currentTarget.select()} />
        <button className="button button-secondary" type="button" onClick={() => void copyKey()}>{mfaText(language, "copy")}</button></div>
    </label>
    {Number.isFinite(expires.getTime()) && <small>{mfaText(language, "expires")} <time dateTime={expires.toISOString()}>{new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" }).format(expires)}</time></small>}
    {feedback && <p role="status">{feedback}</p>}
  </div>;
}

export function MfaRecoveryCodes({ codes, language, onDone, showHeading = true }: {
  codes: string[]; language: UserLanguage; onDone: () => void; showHeading?: boolean;
}) {
  const [feedback, setFeedback] = useState("");
  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setFeedback(mfaText(language, "copied"));
    } catch {
      setFeedback(mfaText(language, "copyFailed"));
    }
  }
  return <section className="mfa-recovery-codes" aria-label={mfaText(language, "recoveryTitle")}>
    {showHeading && <h4>{mfaText(language, "recoveryTitle")}</h4>}
    <p>{mfaText(language, "recoveryHelp")}</p>
    <ul data-no-translate>{codes.map((code, index) => <li key={index}><code>{code}</code></li>)}</ul>
    {feedback && <p role="status">{feedback}</p>}
    <div className="mfa-recovery-actions">
      <button className="button button-secondary" type="button" onClick={() => void copyCodes()}>{mfaText(language, "copyCodes")}</button>
      <button className="button button-primary" type="button" onClick={onDone}>{mfaText(language, "savedCodes")}</button>
    </div>
  </section>;
}

export function mfaFailureKey(message: unknown, status?: number) {
  const detail = typeof message === "string" ? message.toLowerCase() : "";
  if (status === 429 || detail.includes("too many")) return "tooMany";
  if (detail.includes("expired") || detail.includes("enrollment") && detail.includes("invalid")) return "expired";
  if (detail.includes("unavailable")) return "unavailable";
  if (status === 409 || detail.includes("has changed")) return "settingsChanged";
  if (detail.includes("password")) return "invalidPassword";
  if (detail.includes("code") || detail.includes("authenticator")) return "codeInvalid";
  return "operationFailed";
}
