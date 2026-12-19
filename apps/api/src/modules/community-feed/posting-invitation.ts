export const postingInvitationMaxLength = 240;
export const feedPostingInvitationVersion = 17;

export function isSavedPostingInvitation(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0
    && value.length <= postingInvitationMaxLength * 2 && [...value].length <= postingInvitationMaxLength
    && value === value.trim() && !value.includes("\0"));
}
