export const requiredGroupLeaderMessage = "An active group of this type must have an active leader.";

export function isRequiredGroupLeaderError(error: unknown) {
  const details = error as { code?: string; constraint?: string } | null;
  return details?.code === "23514" && details.constraint === "group_type_requires_active_leader";
}
