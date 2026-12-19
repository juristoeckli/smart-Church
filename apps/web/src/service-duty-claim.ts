import type { ServicePosition } from "@smart-church/contracts";

export function canClaimServiceDuty(event: { cancelledAt?: string; importedFrom?: string }, position: ServicePosition) {
  return !!(position.canClaim && position.staffingRoleId && !position.contactId && !position.assigneeName
    && !position.guestAssigneeName && !position.churchToolsManaged && !event.cancelledAt && !event.importedFrom);
}

export function claimServiceDuty(eventId: string, index: number, position: ServicePosition,
  departmentId: string, csrfToken: string, signal?: AbortSignal) {
  return fetch("/api/events/" + encodeURIComponent(eventId) + "/positions/" + index + "/claim", {
    method: "POST",
    headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
    body: JSON.stringify({ expectedPositionName: position.name, staffingRoleId: position.staffingRoleId }),
    signal,
  });
}
