import { useEffect, useState } from "react";
import { normalizeWebsiteVisibility, websiteVisibilityHasRestriction, type WebsiteVisibility } from "@smart-church/contracts";

type Translate = (message: string) => string;
const initial: WebsiteVisibility = { hidden: false, opensAt: null, closesAt: null };

export function websiteVisibilityReady(value: WebsiteVisibility | undefined) {
  return value === undefined || normalizeWebsiteVisibility(value) !== null;
}

function utcInput(value: string | null) {
  return value?.endsWith("Z") ? value.slice(0, -1) : "";
}

function toInstant(value: string): string | null {
  if (!value) return null;
  const date = new Date(value + "Z");
  return Number.isFinite(date.getTime()) ? date.toISOString() : value + "Z";
}

export function WebsiteVisibilityFields({ value, onChange, t }: {
  value: WebsiteVisibility | undefined; onChange: (value: WebsiteVisibility | undefined) => void; t: Translate;
}) {
  const current = value ?? initial;
  function change(changes: Partial<WebsiteVisibility>) {
    const next = { ...current, ...changes };
    onChange(websiteVisibilityHasRestriction(next) ? next : undefined);
  }
  return <details className="website-visibility-settings">
    <summary>{t("Element visibility")}{current.hidden ? " · " + t("Hidden") : current.opensAt || current.closesAt ? " · " + t("Scheduled") : ""}</summary>
    <label className="website-container-toggle"><input type="checkbox" checked={current.hidden}
      onChange={event => change({ hidden: event.target.checked })} />{t("Hide element on published website")}</label>
    <label>{t("Visible from (UTC)")}
      <input type="datetime-local" step=".001" value={utcInput(current.opensAt)} onChange={event => change({ opensAt: toInstant(event.target.value) })} />
    </label>
    <label>{t("Visible until (UTC)")}
      <input type="datetime-local" step=".001" value={utcInput(current.closesAt)} onChange={event => change({ closesAt: toInstant(event.target.value) })} />
    </label>
    <p>{t("Leave either date empty for an open-ended visibility period.")}</p>
    {!websiteVisibilityReady(value) && <p role="alert">{t("Enter a valid visibility period with an end after the start.")}</p>}
  </details>;
}

export function useWebsitePreviewClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
