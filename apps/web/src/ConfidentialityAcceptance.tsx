import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { AuthLanguageSelect, useAuthLanguage } from "./auth-language";
import { ThemeControl, type ThemePreference } from "./ThemeControl";
import { LegalMarkdown } from "./LegalMarkdown";
import { privacyText } from "./privacy-copy";
import "./privacy-settings.css";

type Declaration = {
  required: boolean;
  enabled: boolean;
  revision: number;
  text: string;
  acceptedAt: string | null;
};

export function ConfidentialityAcceptance({
  csrfToken, onAccepted, onDeclined, themePreference, onThemeChange,
}: {
  csrfToken: string;
  onAccepted: () => Promise<boolean>;
  onDeclined: () => Promise<void>;
  themePreference: ThemePreference;
  onThemeChange: (preference: ThemePreference) => void;
}) {
  const { language, selectLanguage, t } = useAuthLanguage();
  const labels = privacyText(language);
  const [declaration, setDeclaration] = useState<Declaration | null>(null);
  const [loadVersion, setLoadVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setDeclaration(null);
    void fetch("/api/auth/confidentiality", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("gateError");
      const result = await response.json() as Declaration;
      if (controller.signal.aborted) return;
      setDeclaration(result);
      if (!result.required && !await onAccepted()) throw new Error("gateError");
    }).catch(() => {
      if (!controller.signal.aborted) setError("gateError");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [loadVersion, onAccepted]);

  async function accept() {
    if (!declaration?.required) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/confidentiality", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ revision: declaration.revision }),
      });
      if (!response.ok) throw new Error("acceptError");
      setDeclaration(await response.json() as Declaration);
      if (!await onAccepted()) throw new Error("acceptError");
    } catch {
      setError("acceptError");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <section className="auth-card confidentiality-card" aria-labelledby="confidentiality-title">
      <div className="auth-language-row"><ThemeControl preference={themePreference} onChange={onThemeChange} language={language} /><AuthLanguageSelect language={language} onChange={selectLanguage} label={t("language")} /></div>
      <a className="auth-brand" href="#home" aria-label={t("brandHome")}><img src="/smart-church-mark.svg" alt="" /><span className="auth-brand-name"><span>smart</span>-Church</span></a>
      <div className="auth-icon"><LockKeyhole size={20} /></div>
      <div className="auth-heading"><h1 id="confidentiality-title">{labels.confidentiality}</h1><p>{labels.gateHelp}</p></div>
      {loading && <p role="status">{labels.loading}</p>}
      {error && <div className="auth-message auth-message-error" role="alert">{error === "gateError" ? labels.gateError : labels.acceptError}</div>}
      {!loading && declaration && <><p className="privacy-revision">{labels.revision} {declaration.revision}{declaration.acceptedAt && " · " + labels.acceptedAt + " " + new Date(declaration.acceptedAt).toLocaleString(language)}</p><div className="privacy-document" tabIndex={0} aria-label={labels.confidentiality}><LegalMarkdown text={declaration.text} /></div></>}
      <div className="confidentiality-actions">
        {error && <button className="button button-secondary" type="button" disabled={busy} onClick={() => setLoadVersion(value => value + 1)}>{labels.reload}</button>}
        <button className="button button-primary" type="button" disabled={busy || loading || !declaration?.required || !!error} onClick={() => void accept()}>{busy ? labels.accepting : labels.accept}</button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => void onDeclined()}>{labels.decline}</button>
      </div>
    </section>
  </main>;
}
