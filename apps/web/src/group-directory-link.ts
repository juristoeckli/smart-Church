export type GroupDirectoryFacet = "category" | "target" | "age";

const uuid = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const route = new RegExp("^#group-directory/(" + uuid + ")/(category|target|age)/(" + uuid + ")$");

export function groupDirectoryLinkFromHash(hash: string): { departmentId: string; kind: GroupDirectoryFacet; id: string } | null {
  const match = route.exec(hash);
  if (!match || match[0] !== hash) return null;
  return { departmentId: match[1].toLowerCase(), kind: match[2] as GroupDirectoryFacet, id: match[3].toLowerCase() };
}

export function groupDirectoryLinkPath(departmentId: string, kind: GroupDirectoryFacet, id: string): string | null {
  const link = groupDirectoryLinkFromHash("#group-directory/" + departmentId + "/" + kind + "/" + id);
  return link ? "/#group-directory/" + link.departmentId + "/" + link.kind + "/" + link.id : null;
}
