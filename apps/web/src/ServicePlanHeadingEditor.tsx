import type { ServicePlanItem } from "@smart-church/contracts";
import { translate } from "./i18n";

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
  return <div className="service-heading-editor">
    <label>{translate("events.headingTitle")}
      <input required maxLength={160} value={item.title} onChange={event => onChange({ title: event.currentTarget.value })} />
    </label>
    <label>{translate("events.headingDuration")}
      <input type="number" min={1} max={86400} step={1} placeholder={translate("events.headingAuto")}
        value={item.sectionDurationSeconds ?? ""}
        onChange={event => onChange({ sectionDurationSeconds: event.currentTarget.value === "" ? undefined : event.currentTarget.valueAsNumber })} />
    </label>
    <p>{translate("events.headingDurationPreview").replace("{duration}", () => formatHeadingDuration(duration))}</p>
  </div>;
}
