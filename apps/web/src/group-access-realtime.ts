const groupAccessActions = new Set([
  "group-visibility-changed", "members-updated", "membership-updated", "membership-bulk-updated",
  "membership-bulk-assigned", "membership-rules-updated", "member-added", "invitation-accepted",
  "connected-member-admitted", "approved", "waitlist-member-promoted", "waitlist-batch-promoted",
  "lifecycle-updated", "group-deleted", "automatic-membership-updated",
  "scheduled-registration-group-ended",
]);

export function isGroupAccessChange(payload: unknown) {
  return Boolean(payload && typeof payload === "object" && "action" in payload
    && typeof payload.action === "string" && groupAccessActions.has(payload.action));
}
