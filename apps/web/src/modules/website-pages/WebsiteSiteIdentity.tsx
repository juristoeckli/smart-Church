import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-site-identity.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Props = Scope & { t: (message: string) => string; publicEnabled?: boolean; onChanged?: () => void };
type Address = { line1: string; line2: string; postalCode: string; city: string; region: string; country: string };
type SocialLink = { label: string; href: string };
type ServiceHours = { day: number; opens: string; closes: string };
type Identity = {
  organizationName: string; address: Address; email: string; phone: string;
  socialLinks: SocialLink[]; serviceHours: ServiceHours[]; googleVerification: string; bingVerification: string;
};
type Settings = Identity & { revision: number };

const base = "/api/modules/website-pages/site-identity";
const failedLoad = "Could not load public website details.";
const failedSave = "Could not save public website details.";
const addressFields: Array<{ key: keyof Address; label: string; max: number; autoComplete: string }> = [
  { key: "line1", label: "Street address", max: 160, autoComplete: "address-line1" },
  { key: "line2", label: "Address line 2", max: 160, autoComplete: "address-line2" },
  { key: "postalCode", label: "Postal code", max: 32, autoComplete: "postal-code" },
  { key: "city", label: "City", max: 120, autoComplete: "address-level2" },
  { key: "region", label: "Region", max: 120, autoComplete: "address-level1" },
  { key: "country", label: "Country", max: 80, autoComplete: "country-name" },
];
const maxSocialLinks = 12;
const maxHours = 28;
const weekdays = [1, 2, 3, 4, 5, 6, 7];
const wallTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

async function request(
  scope: Pick<Scope, "departmentId" | "csrfToken">,
  signal: AbortSignal,
  body?: Identity & { expectedRevision: number },
) {
  const fallback = body ? failedSave : failedLoad;
  const response = await fetch(base, {
    signal, cache: "no-store",
    headers: { "x-department-id": scope.departmentId, ...(body && { "content-type": "application/json", "x-csrf-token": scope.csrfToken }) },
    ...(body && { method: "PUT", body: JSON.stringify(body) }),
  }).catch(() => { throw new Error(fallback); });
  const content = await response.json().catch(() => null) as (Settings & { error?: unknown }) | null;
  if (!response.ok || !content) {
    throw new Error(response.status < 500 && typeof content?.error === "string" && content.error.length <= 180 ? content.error : fallback);
  }
  return content;
}

function serviceHoursError(value: ServiceHours[]) {
  const ordered = [...value].sort((left, right) => left.day - right.day || left.opens.localeCompare(right.opens));
  if (ordered.some(hour => !weekdays.includes(hour.day) || !wallTime.test(hour.opens) || !wallTime.test(hour.closes))) {
    return "Choose a day and both times for every service-hours entry.";
  }
  if (ordered.some(hour => hour.closes <= hour.opens)) return "Each closing time must be after its opening time.";
  if (ordered.some((hour, index) => ordered[index - 1]?.day === hour.day && ordered[index - 1]!.closes > hour.opens)) {
    return "Service hours on the same day cannot overlap.";
  }
  return "";
}

function IdentityEditor({ departmentId, csrfToken, language, t, publicEnabled, onChanged }: Props) {
  const [opened, setOpened] = useState(false);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const operation = useRef<AbortController | null>(null);
  const heading = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void request({ departmentId, csrfToken }, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setSaved(value); setDraft(value); } })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : failedLoad); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, csrfToken, opened, reload]);

  useEffect(() => () => operation.current?.abort(), []);

  function edit<K extends keyof Identity>(key: K, value: Identity[K]) {
    setStatus("");
    setDraft(current => current && { ...current, [key]: value });
  }

  function updateLink(index: number, patch: Partial<SocialLink>) {
    if (draft) edit("socialLinks", draft.socialLinks.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  function updateHours(index: number, patch: Partial<ServiceHours>) {
    if (draft) edit("serviceHours", draft.serviceHours.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  function reloadSaved() {
    setStatus("");
    setReload(value => value + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || loading || operation.current) return;
    const errorMessage = serviceHoursError(draft.serviceHours);
    setStatus("");
    setError(errorMessage);
    if (errorMessage) {
      requestAnimationFrame(() => heading.current?.focus());
      return;
    }
    const { revision, ...values } = draft;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    try {
      const next = await request({ departmentId, csrfToken }, controller.signal, { ...values, expectedRevision: revision });
      if (controller.signal.aborted) return;
      setSaved(next);
      setDraft(next);
      setStatus("Public website details saved.");
      if (next.revision !== revision) onChanged?.();
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : failedSave);
        requestAnimationFrame(() => heading.current?.focus());
      }
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  const disabled = loading || saving;
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(saved));
  const weekday = new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" });
  return <details className="module-card website-site-identity" onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{t("Public website identity")}</summary>
    {opened && <>
      <p>{t("These contact details, links and service hours appear on the public website when it is enabled.")}</p>
      {publicEnabled !== undefined && <p className="website-site-identity-state">
        <strong>{t(publicEnabled ? "Public website is enabled." : "Public website is disabled.")}</strong>
      </p>}
      {loading && <p role="status">{t("Loading public website details…")}</p>}
      {error && <p tabIndex={-1} ref={heading} role="alert">{t(error)}</p>}
      {status && <p role="status">{t(status)}</p>}
      {!draft && error && <button type="button" disabled={loading} onClick={reloadSaved}>{t("Reload saved details")}</button>}
      {draft && <form onSubmit={save} aria-busy={disabled}>
        <fieldset disabled={disabled}>
          <section>
            <h3>{t("Public contact details")}</h3>
            <div className="website-site-identity-grid">
              <label>{t("Organization name")}
                <input value={draft.organizationName} maxLength={160} autoComplete="organization" onChange={event => edit("organizationName", event.target.value)} />
              </label>
              <label>{t("Public email address")}
                <input type="email" value={draft.email} maxLength={254} autoComplete="email" onChange={event => edit("email", event.target.value)} />
              </label>
              <label>{t("Public phone number")}
                <input type="tel" value={draft.phone} maxLength={48} autoComplete="tel" onChange={event => edit("phone", event.target.value)} />
              </label>
            </div>
            <h4>{t("Postal address")}</h4>
            <div className="website-site-identity-grid">
              {addressFields.map(({ key, label, max, autoComplete }) => <label key={key}>{t(label)}
                <input value={draft.address[key]} maxLength={max} autoComplete={autoComplete}
                  onChange={event => edit("address", { ...draft.address, [key]: event.target.value })} />
              </label>)}
            </div>
          </section>

          <section>
            <h3>{t("Social links")}</h3>
            {draft.socialLinks.map((link, index) => <fieldset className="website-site-identity-row" key={index}>
              <legend>{t("Social link")} {index + 1}</legend>
              <label>{t("Link label")}<input required value={link.label} maxLength={80} onChange={event => updateLink(index, { label: event.target.value })} /></label>
              <label>{t("HTTPS profile URL")}<input required type="url" value={link.href} maxLength={2000} autoComplete="off"
                onChange={event => updateLink(index, { href: event.target.value })} /></label>
              <button type="button" onClick={() => edit("socialLinks", draft.socialLinks.filter((_, position) => position !== index))}>{t("Remove social link")}</button>
            </fieldset>)}
            <button type="button" disabled={draft.socialLinks.length >= maxSocialLinks}
              onClick={() => edit("socialLinks", [...draft.socialLinks, { label: "", href: "" }])}>{t("Add social link")}</button>
          </section>

          <section>
            <h3>{t("Weekly service hours")}</h3>
            <p>{t("Use the location’s local time. Each interval opens and closes on the same day.")}</p>
            {draft.serviceHours.map((hours, index) => <fieldset className="website-site-identity-row hours" key={index}>
              <legend>{t("Service-hours entry")} {index + 1}</legend>
              <label>{t("Day")}<select required value={hours.day || ""} onChange={event => updateHours(index, { day: Number(event.target.value) })}>
                <option value="">{t("Choose a day")}</option>
                {weekdays.map(day => <option key={day} value={day}>{weekday.format(new Date(Date.UTC(2024, 0, day)))}</option>)}
              </select></label>
              <label>{t("Opens")}<input required type="time" step={60} value={hours.opens} onChange={event => updateHours(index, { opens: event.target.value })} /></label>
              <label>{t("Closes")}<input required type="time" step={60} value={hours.closes} onChange={event => updateHours(index, { closes: event.target.value })} /></label>
              <button type="button" onClick={() => edit("serviceHours", draft.serviceHours.filter((_, position) => position !== index))}>{t("Remove service hours")}</button>
            </fieldset>)}
            <button type="button" disabled={draft.serviceHours.length >= maxHours}
              onClick={() => edit("serviceHours", [...draft.serviceHours, { day: 0, opens: "", closes: "" }])}>{t("Add service hours")}</button>
          </section>

          <section>
            <h3>{t("Search engine verification")}</h3>
            <p>{t("Enter only the verification code. The website includes it in its public page metadata.")}</p>
            <div className="website-site-identity-grid">
              <label>{t("Google verification code")}
                <input value={draft.googleVerification} maxLength={256} autoCapitalize="none" spellCheck={false} autoComplete="off"
                  onChange={event => edit("googleVerification", event.target.value)} />
              </label>
              <label>{t("Bing verification code")}
                <input value={draft.bingVerification} maxLength={256} autoCapitalize="none" spellCheck={false} autoComplete="off"
                  onChange={event => edit("bingVerification", event.target.value)} />
              </label>
            </div>
          </section>

          <div className="website-page-actions">
            <button type="submit" className="button button-primary" disabled={!dirty}>{t("Save public website details")}</button>
            <button type="button" onClick={reloadSaved}>{t("Reload saved details")}</button>
          </div>
        </fieldset>
      </form>}
    </>}
  </details>;
}

export function WebsiteSiteIdentity(props: Props) {
  return <IdentityEditor key={props.departmentId} {...props} />;
}
