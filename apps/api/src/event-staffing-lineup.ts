import type { ServicePosition } from "@smart-church/contracts";
import { staffingCategoryKey } from "./event-staffing-categories.js";

export type StaffingPositionAssignment = {
  positionIndex: number;
  positionName: string;
  expectedContactId?: string;
  expectedGuestAssigneeName?: string;
  contactId?: string;
  expectedStaffingRoleId?: string | null;
};

export type StaffingBulkAssignment = {
  rosterRevision?: string;
  contactId: string | null;
  guestAssigneeName?: string;
  confirm?: boolean;
  lineupCategory?: string;
  assignments: StaffingPositionAssignment[];
};

type ReviewedLineup = {
  categoryKey: string;
  contactIds: string[];
};

export function reviewedStaffingLineup(body: StaffingBulkAssignment): { lineup?: ReviewedLineup; error?: string } {
  if (body.lineupCategory === undefined) {
    return body.assignments.some(assignment => assignment.contactId !== undefined ||
      (assignment.expectedStaffingRoleId !== undefined && body.guestAssigneeName === undefined && assignment.expectedGuestAssigneeName === undefined))
      ? { error: "Include the staffing category when assigning a reviewed lineup." } : {};
  }
  const categoryKey = staffingCategoryKey(body.lineupCategory);
  const contactIds = body.assignments.flatMap(assignment => assignment.contactId ? [assignment.contactId.toLowerCase()] : []);
  if (!categoryKey || body.contactId !== null || body.guestAssigneeName !== undefined || body.assignments.length > 40 || contactIds.length !== body.assignments.length ||
    body.assignments.some(assignment => assignment.expectedContactId || assignment.expectedGuestAssigneeName !== undefined || assignment.expectedStaffingRoleId === undefined)) {
    return { error: "Choose a staffing category, a current unfilled role and an active volunteer for each lineup entry." };
  }
  if (new Set(contactIds).size !== contactIds.length) return { error: "Choose each volunteer once in the lineup." };
  return { lineup: { categoryKey, contactIds } };
}

export function staffingLineupSlotMatches(lineup: ReviewedLineup, assignment: StaffingPositionAssignment, position: ServicePosition) {
  return staffingCategoryKey(position.category) === lineup.categoryKey &&
    (position.staffingRoleId?.toLowerCase() ?? null) === (assignment.expectedStaffingRoleId?.toLowerCase() ?? null);
}
