import { useId } from "react";
import type { ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { translate } from "./i18n";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";

type ResponseStatus = NonNullable<ServicePosition["responseStatus"]>;

export function ServicePositionResponse({ position, onChange }: {
  position: ServicePosition;
  onChange: (status: ResponseStatus) => void;
}) {
  const helpId = useId();
  const restricted = position.canDecline === false;
  const control = <select aria-label={translate("events.positionResponse").replace("{position}", position.name)}
      aria-describedby={restricted ? helpId : undefined}
      value={position.responseStatus ?? "pending"}
      onChange={(event) => onChange(event.target.value as ResponseStatus)}>
      <option value="pending" disabled={restricted}>{translate("events.chooseResponse")}</option>
      <option value="accepted">{translate("events.accept")}</option>
      {(!restricted || position.responseStatus === "declined") && <option value="declined" disabled={restricted}>{translate("events.decline")}</option>}
    </select>;
  return restricted ? <div className="event-position-response">
    {control}
    <small id={helpId}>{translate("events.contactManagerToDecline")}</small>
  </div> : control;
}

export function preservePositionResponses(event: ServiceEvent, previous: ServiceEvent, roles: readonly ServiceStaffingRole[]): ServiceEvent {
  const previousPositions = previous.positions ?? [];
  const ownContactIds = new Set(previousPositions.filter((position) => position.canRespond && position.contactId).map((position) => position.contactId));
  const retained = new Set<number>();
  return {
    ...event,
    positions: event.positions?.map((position) => {
      const name = position.name.trim().toLocaleLowerCase();
      const oldIndex = previousPositions.findIndex((oldPosition, index) => !retained.has(index)
        && oldPosition.contactId === position.contactId && oldPosition.name.trim().toLocaleLowerCase() === name);
      const oldPosition = previousPositions[oldIndex];
      if (oldPosition) retained.add(oldIndex);

      const canRespond = position.canRespond ?? ownContactIds.has(position.contactId);
      const role = roles.find((item) => item.id === position.staffingRoleId);
      const previousPolicy = previousPositions.find((item) => item.canRespond && item.staffingRoleId === position.staffingRoleId)?.canDecline;
      const canDecline = canRespond && position.staffingRoleId
        ? position.canDecline ?? (role ? role.selfDeclineAllowed !== false : previousPolicy)
        : undefined;
      return {
        ...position,
        responseStatus: position.responseStatus ?? (position.contactId ? oldPosition?.responseStatus ?? "pending" : undefined),
        canRespond,
        canDecline,
      };
    }),
  };
}
