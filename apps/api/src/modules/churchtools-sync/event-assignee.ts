export const concealedChurchToolsAssigneeLabel = "Name hidden in ChurchTools";

export function isConcealedChurchToolsPerson(person: unknown): boolean {
  return Boolean(person && typeof person === "object" && "icon" in person && person.icon === "user-shield");
}
