import { isPastorServiceRole, type ServicePosition } from "@smart-church/contracts";
import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "./modules/churchtools-sync/event-assignee.js";

// Only consume the already permission-filtered and response-resolved event positions.
export function serviceEventPastors(positions: readonly ServicePosition[]) {
  const names = new Set<string>();
  for (const position of positions) {
    if (!isPastorServiceRole(position.name) || (position.responseStatus ?? position.sourceResponseStatus) === "declined") continue;
    const name = position.assigneeName?.trim();
    if (name && name !== concealedChurchToolsAssigneeLabel && name !== unresolvedChurchToolsAssigneeLabel) names.add(name);
  }
  return [...names];
}
