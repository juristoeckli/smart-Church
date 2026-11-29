import { useEffect, useState } from "react";
import { serviceEventBuiltInFactKeys, type ServiceEventBuiltInFact, type ServiceEventFactDefinition, type ServiceEventFactSelection } from "@smart-church/contracts";
import { translate } from "./i18n";

const labels = { visitors: "events.factVisitors", firstTimeVisitors: "events.factFirstTimeVisitors", collection: "events.factCollection" } as const;
export function builtInEventFactLabel(key: ServiceEventBuiltInFact) { return translate(labels[key]); }

export function useEventFactDefinitions(departmentId: string, enabled: boolean) {
  const [state, setState] = useState<{ departmentId: string; definitions?: ServiceEventFactDefinition[]; failed?: true }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch("/api/events/recorded-fact-definitions", { signal: controller.signal, headers: { "x-department-id": departmentId } })
      .then(async response => {
        if (!response.ok) throw new Error();
        const { definitions } = await response.json() as { definitions: ServiceEventFactDefinition[] };
        if (!controller.signal.aborted) setState({ departmentId, definitions });
      }).catch(() => { if (!controller.signal.aborted) setState({ departmentId, failed: true }); });
    return () => controller.abort();
  }, [departmentId, enabled]);
  return state?.departmentId === departmentId ? state : undefined;
}

export function EventFactSelectionFields({ value, state, onChange }: {
  value: ServiceEventFactSelection;
  state: ReturnType<typeof useEventFactDefinitions>;
  onChange: (selection: ServiceEventFactSelection) => void;
}) {
  const builtIns = value.builtInFactKeys;
  const customIds = value.factDefinitionIds;
  const activeDefinitions = state?.definitions?.filter(definition => !definition.archivedAt);
  return <fieldset className="worship-editor">
    <legend>{translate("events.factSelection")}</legend>
    <label><input type="checkbox" checked={builtIns == null} onChange={event => onChange({ ...value,
      builtInFactKeys: event.currentTarget.checked ? null : [...serviceEventBuiltInFactKeys],
    })} /> {translate("events.factUseAllBuiltIn")}</label>
    {builtIns != null && <div className="form-row">{serviceEventBuiltInFactKeys.map(key => <label key={key}>
      <input type="checkbox" checked={builtIns.includes(key)} onChange={event => {
        const selected = event.currentTarget.checked ? [...builtIns, key] : builtIns.filter(candidate => candidate !== key);
        onChange({ ...value, builtInFactKeys: serviceEventBuiltInFactKeys.filter(candidate => selected.includes(candidate)) });
      }} /> {builtInEventFactLabel(key)}
    </label>)}</div>}
    <label><input type="checkbox" checked={customIds == null} onChange={event => onChange({ ...value,
      factDefinitionIds: event.currentTarget.checked ? null : [],
    })} /> {translate("events.factUseAllCustom")}</label>
    {customIds != null && <>
      {activeDefinitions === undefined && <p role={state?.failed ? "alert" : "status"}>
        {translate(state?.failed ? "events.factDefinitionsLoadFailed" : "events.factDefinitionsLoading")}
      </p>}
      {activeDefinitions?.length === 0 && <p>{translate("events.factNoCustomDefinitions")}</p>}
      {activeDefinitions?.map(definition => <label key={definition.id}>
        <input type="checkbox" checked={customIds.includes(definition.id)}
          disabled={customIds.length >= 100 && !customIds.includes(definition.id)} onChange={event => onChange({ ...value,
            factDefinitionIds: event.currentTarget.checked ? [...customIds, definition.id].sort() : customIds.filter(id => id !== definition.id),
          })} /> {definition.label}{definition.unit ? " (" + definition.unit + ")" : ""}
      </label>)}
    </>}
  </fieldset>;
}
