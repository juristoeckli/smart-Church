import type { GroupPublicSignupState } from "@smart-church/contracts";

export type GroupDirectoryFacet = "category" | "target" | "age" | "signup" | "type";

export const groupSignupStateLabels: Record<GroupPublicSignupState, string> = {
  open: "Signup open",
  scheduled: "Signup scheduled",
  closed: "Signup closed",
  disabled: "Public signup unavailable",
};

export function isGroupSignupState(value: string): value is GroupPublicSignupState {
  return Object.hasOwn(groupSignupStateLabels, value);
}

const uuid = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const route = new RegExp("^#group-directory/(" + uuid + ")/(category|target|age|signup|type)/([0-9a-zA-Z-]+)$");
const uuidPattern = new RegExp("^" + uuid + "$");

export function groupDirectoryLinkFromHash(hash: string): { departmentId: string; kind: GroupDirectoryFacet; id: string } | null {
  const match = route.exec(hash);
  if (!match || match[0] !== hash) return null;
  if (!(match[2] === "signup" ? isGroupSignupState(match[3]) : uuidPattern.test(match[3]))) return null;
  return { departmentId: match[1].toLowerCase(), kind: match[2] as GroupDirectoryFacet, id: match[3].toLowerCase() };
}

export function groupDirectoryLinkPath(departmentId: string, kind: GroupDirectoryFacet, id: string): string | null {
  const link = groupDirectoryLinkFromHash("#group-directory/" + departmentId + "/" + kind + "/" + id);
  return link ? "/#group-directory/" + link.departmentId + "/" + link.kind + "/" + link.id : null;
}
