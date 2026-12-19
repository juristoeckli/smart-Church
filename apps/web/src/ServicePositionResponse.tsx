import { useEffect, useId, useRef, useState } from "react";
import { DutyAcceptanceForm, DutyDeclineForm } from "./DutyDeclineForm";
import type { ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { translate } from "./i18n";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";

type ResponseStatus = NonNullable<ServicePosition["responseStatus"]>;

export function ServicePositionResponse({ position, onChange }: {
  position: ServicePosition;
  onChange: (status: ResponseStatus, reason?: string) => Promise<boolean>;
}) {
  const helpId = useId();
  const [commenting, setCommenting] = useState<"accepted" | "declined">();
  const restricted = position.canDecline === false;
  const control = <select aria-label={translate("events.positionResponse").replace("{position}", position.name)}
      aria-describedby={restricted ? helpId : undefined}
      disabled={Boolean(commenting)}
      value={position.responseStatus ?? "pending"}
      onChange={event => {
        const status = event.currentTarget.value as ResponseStatus;
        if (status === "declined" || (status === "accepted" && position.canCommentOnConfirmation)) setCommenting(status);
        else void onChange(status);
      }}>
      <option value="pending" disabled={restricted}>{translate("events.chooseResponse")}</option>
      <option value="accepted">{translate("events.accept")}</option>
      {(!restricted || position.responseStatus === "declined") && <option value="declined" disabled={restricted}>{translate("events.decline")}</option>}
    </select>;
  if (!restricted && !commenting) return control;
  return <div className="event-position-response">
    {control}
    {restricted && <small id={helpId}>{translate("events.contactManagerToDecline")}</small>}
    {commenting === "declined" && <DutyDeclineForm onCancel={() => setCommenting(undefined)}
      onConfirm={reason => onChange("declined", reason)} />}
    {commenting === "accepted" && <DutyAcceptanceForm onCancel={() => setCommenting(undefined)}
      onConfirm={comment => onChange("accepted", comment)} />}
  </div>;
}

export function UndoDutyResponseButton({ undo, onUndo }: {
  undo: NonNullable<ServicePosition["responseUndo"]>;
  onUndo: (responseId: string) => Promise<void>;
}) {
  const expires = Date.parse(undo.expiresAt);
  const [expired, setExpired] = useState(() => Date.now() >= expires);
  const [busy, setBusy] = useState(false);
  const requestPending = useRef(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [expires]);
  if (expired || !Number.isFinite(expires)) return null;
  async function submit() {
    if (requestPending.current || Date.now() >= expires) return;
    requestPending.current = true;
    setBusy(true);
    try { await onUndo(undo.id); }
    finally { requestPending.current = false; setBusy(false); }
  }
  return <button type="button" className="button button-secondary" disabled={busy} onClick={() => void submit()}>
    {translate(busy ? "events.undoDutyResponsePending" : "events.undoDutyResponse")}
  </button>;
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
      const reminderPosition = oldPosition?.staffingRoleId === position.staffingRoleId ? oldPosition : undefined;
      const previousPolicy = previousPositions.find((item) => item.canRespond && item.staffingRoleId === position.staffingRoleId)?.canDecline;
      const canDecline = canRespond && position.staffingRoleId
        ? position.canDecline ?? (role ? role.selfDeclineAllowed !== false : previousPolicy)
        : undefined;
      return {
        ...position,
        responseStatus: position.responseStatus ?? (position.contactId ? oldPosition?.responseStatus ?? "pending" : undefined),
        lastConfirmedReminderEmailSentAt: position.lastConfirmedReminderEmailSentAt ?? reminderPosition?.lastConfirmedReminderEmailSentAt,
        lastUnansweredReminderEmailSentAt: position.lastUnansweredReminderEmailSentAt ?? reminderPosition?.lastUnansweredReminderEmailSentAt,
        canRespond,
        canDecline,
      };
    }),
  };
}
