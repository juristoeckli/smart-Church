import { useId, useState, type ReactNode } from "react";
import type { Contact } from "@smart-church/contracts";
import { translate } from "./i18n";

export function ServiceResponsiblePeopleFields({ contacts, ids, onChange, help, children }: {
  contacts: readonly Contact[];
  ids: readonly string[];
  onChange: (ids: string[]) => void;
  help: string;
  children?: ReactNode;
}) {
  const descriptionId = useId();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const active = contacts.filter(contact => !contact.archivedAt);
  const choices = active.filter(contact => ids.includes(contact.id) ||
    `${contact.firstName} ${contact.lastName}`.toLocaleLowerCase().includes(query));

  return <fieldset className="event-responsible-picker" aria-describedby={descriptionId}>
    <legend>{translate("events.responsiblePeople")}</legend>
    <p id={descriptionId}>{help}</p>
    <label className="event-responsible-search">{translate("events.findResponsiblePerson")}<input type="search"
      maxLength={120} value={search} onChange={change => setSearch(change.currentTarget.value)}
      placeholder={translate("events.searchResponsibleNames")} /></label>
    <div className="event-responsible-picker-list">
      {choices.map(contact => {
        const checked = ids.includes(contact.id);
        return <label key={contact.id}><input type="checkbox" checked={checked} disabled={!checked && ids.length >= 20}
          onChange={change => onChange(change.currentTarget.checked ? [...ids, contact.id] : ids.filter(id => id !== contact.id))} />
          {contact.firstName} {contact.lastName}</label>;
      })}
      {!choices.length && <p>{translate(active.length ? "events.noMatchingResponsiblePeople" : "events.noActiveResponsiblePeople")}</p>}
    </div>
    <div className="event-responsible-picker-actions"><small>{translate("events.responsiblePeopleSelected").replace("{count}", String(ids.length))}</small>
      <button className="button button-secondary" type="button" disabled={!ids.length} onClick={() => onChange([])}>{translate("events.clearResponsiblePeople")}</button>
    </div>
    {children}
  </fieldset>;
}

export function ServiceStaffingDelegationField({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return <label className="event-all-day-toggle"><input type="checkbox" name="delegateStaffing" checked={value}
    onChange={change => onChange(change.currentTarget.checked)} /><span>{translate("events.delegateStaffing")}</span>
    <small>{translate("events.delegateStaffingHint")}</small></label>;
}
