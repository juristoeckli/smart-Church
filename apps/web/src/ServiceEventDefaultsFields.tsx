import type { Contact, ServiceEventTemplateDefaults } from "@smart-church/contracts";
import { EventFactSelectionFields, useEventFactDefinitions } from "./EventFactSelectionFields";
import { ServiceResponsiblePeopleFields, ServiceStaffingDelegationField } from "./ServiceResponsiblePeopleFields";
import { translate } from "./i18n";

const eventKinds = ["service", "meeting", "community", "other"] as const;
const fields = ["title", "kind", "location", "description", "startTime", "endTime"] as const;

export function applyServiceEventDefaults(form: HTMLFormElement, defaults: ServiceEventTemplateDefaults, allDay: boolean) {
  for (const field of fields) {
    const value = defaults[field];
    if (!value || (allDay && (field === "startTime" || field === "endTime"))) continue;
    const input = form.elements.namedItem(field);
    if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement) {
      input.value = value;
    }
  }
}

export function ServiceEventDefaultsFields({ departmentId, contacts, value, onChange }: {
  departmentId: string;
  contacts: readonly Contact[];
  value?: ServiceEventTemplateDefaults | null;
  onChange: (defaults: ServiceEventTemplateDefaults) => void;
}) {
  const defaults = value ?? {};
  const responsibleIds = defaults.localResponsibleContactIds ?? [];
  const visibleResponsibleIds = responsibleIds.filter(id => contacts.some(contact => !contact.archivedAt && contact.id === id));
  const definitions = useEventFactDefinitions(departmentId, true);
  function update<K extends keyof ServiceEventTemplateDefaults>(field: K, next: ServiceEventTemplateDefaults[K]) {
    onChange({ ...defaults, [field]: next || undefined });
  }

  return <fieldset className="worship-editor">
    <legend>{translate("events.serviceTemplateEventDefaults")}</legend>
    <div className="form-row">
      <label>{translate("events.titleField")}<input maxLength={160} value={defaults.title ?? ""}
        onChange={event => update("title", event.currentTarget.value)} /></label>
      <label>{translate("events.typeField")}<select value={defaults.kind ?? ""}
        onChange={event => update("kind", eventKinds.find(kind => kind === event.currentTarget.value))}>
        <option value="">{translate("events.optional")}</option>
        {eventKinds.map(kind => <option value={kind} key={kind}>{translate(`events.kind.${kind}`)}</option>)}
      </select></label>
      <label>{translate("events.locationBuilding")}<input maxLength={160} value={defaults.location ?? ""}
        onChange={event => update("location", event.currentTarget.value)} /></label>
    </div>
    <div className="form-row">
      <label>{translate("events.startsAt")}<input type="time" value={defaults.startTime ?? ""} required={!!defaults.endTime}
        onChange={event => update("startTime", event.currentTarget.value)} /></label>
      <label>{translate("events.endsAt")}<input type="time" value={defaults.endTime ?? ""}
        onChange={event => update("endTime", event.currentTarget.value)} /></label>
    </div>
    <label>{translate("events.descriptionField")}<textarea rows={2} maxLength={2000} value={defaults.description ?? ""}
      onChange={event => update("description", event.currentTarget.value)} /></label>
    <ServiceResponsiblePeopleFields contacts={contacts} ids={visibleResponsibleIds}
      help={translate("events.templateResponsiblePeopleHint")}
      onChange={localResponsibleContactIds => onChange({ ...defaults, localResponsibleContactIds })} />
    <ServiceStaffingDelegationField value={defaults.delegateStaffing ?? false}
      onChange={delegateStaffing => onChange({ ...defaults, delegateStaffing })} />
    <EventFactSelectionFields value={{ factDefinitionIds: defaults.factDefinitionIds, builtInFactKeys: defaults.builtInFactKeys }}
      onChange={selection => onChange({ ...defaults, ...selection })} state={definitions} />
  </fieldset>;
}
