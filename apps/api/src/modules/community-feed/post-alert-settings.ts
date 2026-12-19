export const feedPostAlertVersion = 18;
export const postAlertDefaults = ["none", "members", "audience"] as const;
export const postAlertOverrides = ["inherit", "notify", "mute"] as const;
export type PostAlertDefault = (typeof postAlertDefaults)[number] | null;
export type PostAlertOverride = (typeof postAlertOverrides)[number];
export type SavedPostAlertOverride = Exclude<PostAlertOverride, "inherit">;

export function isPostAlertDefault(value: unknown): value is PostAlertDefault {
  return value === null || value === "none" || value === "members" || value === "audience";
}

export function isSavedPostAlertOverride(value: unknown): value is SavedPostAlertOverride {
  return value === "notify" || value === "mute";
}
