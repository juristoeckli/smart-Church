import { servicePlanHeadingDurations, type ServicePlanItem } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";

export function sectionItemTotals(items: readonly ServicePlanItem[]) {
  return servicePlanHeadingDurations(items.map(item => item.isSectionHeading && item.sectionDurationSeconds !== undefined
    ? { ...item, sectionDurationSeconds: undefined } : item));
}

export function formatHeadingDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = String(seconds % 60).padStart(2, "0");
  return minutes + ":" + remainder;
}

export function ServicePlanHeadingEditor({ item, duration, onChange }: {
  item: ServicePlanItem;
  duration: number;
  onChange: (patch: Partial<Pick<ServicePlanItem, "title" | "sectionDurationSeconds">>) => void;
}) {
  const fixed = item.sectionDurationSeconds;
  const difference = duration - (fixed ?? duration);
  const [total, over, remaining, exact, automatic] = {
    en: ["Item total", "Over by", "Remaining", "Fits exactly", "Use automatic total"],
    de: ["Summe der Punkte", "Überschreitung", "Verbleibend", "Passt genau", "Automatische Summe verwenden"],
    fr: ["Total des éléments", "Dépassement", "Temps restant", "Durée exacte", "Utiliser le total automatique"],
    it: ["Totale delle voci", "Eccedenza", "Tempo rimanente", "Durata esatta", "Usa il totale automatico"],
  }[getActiveLanguage()];
  return <div className="service-heading-editor">
    <label>{translate("events.headingTitle")}
      <input required maxLength={160} value={item.title} onChange={event => onChange({ title: event.currentTarget.value })} />
    </label>
    <label>{translate("events.headingDuration")}
      <input type="number" min={1} max={86400} step={1} placeholder={translate("events.headingAuto")}
        value={item.sectionDurationSeconds ?? ""}
        onChange={event => onChange({ sectionDurationSeconds: event.currentTarget.value === "" ? undefined : event.currentTarget.valueAsNumber })} />
    </label>
    <p>{translate("events.headingDurationPreview").replace("{duration}", () => formatHeadingDuration(fixed ?? duration))}</p>
    {fixed !== undefined && <div>
      <p role="status">{total} {formatHeadingDuration(duration)} · <strong>{difference
        ? (difference > 0 ? over : remaining) + " " + formatHeadingDuration(Math.abs(difference))
        : exact}</strong></p>
      <button type="button" className="button button-secondary"
        onClick={() => onChange({ sectionDurationSeconds: undefined })}>{automatic}</button>
    </div>}
  </div>;
}
