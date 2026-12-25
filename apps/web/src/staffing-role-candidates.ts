import { useEffect, useMemo, useState } from "react";

type LinkedRole = { staffingRoleId?: string; onlyAssignFromGroups?: boolean };
type CatalogRole = { id: string; onlyAssignFromGroups?: boolean };
const emptyCandidates = new Map<string, ReadonlySet<string>>();

export function isRestrictedStaffingRole(position: LinkedRole, roles: readonly CatalogRole[]) {
  const roleId = position.staffingRoleId?.toLowerCase();
  if (!roleId) return false;
  const catalog = roles.find(role => role.id.toLowerCase() === roleId);
  return catalog?.onlyAssignFromGroups === true || position.onlyAssignFromGroups === true;
}

export function restrictedStaffingRoleIds(positions: readonly LinkedRole[], roles: readonly CatalogRole[]) {
  return [...new Set(positions.flatMap(position =>
    position.staffingRoleId && isRestrictedStaffingRole(position, roles) ? [position.staffingRoleId.toLowerCase()] : [],
  ))].sort();
}

export function useStaffingRoleCandidates(departmentId: string, roleIds: readonly string[], eventId?: string) {
  const ids = roleIds.join(",");
  const [revision, setRevision] = useState(0);
  const scope = useMemo(() => ({ departmentId, eventId, ids, revision }), [departmentId, eventId, ids, revision]);
  const [result, setResult] = useState<{ scope: typeof scope; roles: ReadonlyMap<string, ReadonlySet<string>> }>();

  useEffect(() => {
    if (!ids || !departmentId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ roleIds: ids, ...(eventId ? { eventId } : {}) });
    void fetch("/api/events/staffing-role-candidates?" + query, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const { roles } = await response.json() as { roles: Array<{ roleId: string; eligibleContactIds: string[] }> };
      if (!Array.isArray(roles)) throw new Error();
      const result = new Map(roles.flatMap(role => typeof role?.roleId === "string" && Array.isArray(role.eligibleContactIds)
        ? [[role.roleId.toLowerCase(), new Set(role.eligibleContactIds.filter(id => typeof id === "string").map(id => id.toLowerCase()))] as const] : []));
      if (!controller.signal.aborted) setResult({ scope, roles: result });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ scope, roles: emptyCandidates });
    });
    return () => controller.abort();
  }, [departmentId, eventId, ids, scope]);

  const candidates = result?.scope === scope ? result.roles : emptyCandidates;
  return {
    allowed: (contactId: string, required: readonly string[] = roleIds) =>
      required.every(role => candidates.get(role)?.has(contactId.toLowerCase()) === true),
    loading: Boolean(ids && result?.scope !== scope),
    checked: (roleId: string) => candidates.has(roleId.toLowerCase()),
    incomplete: roleIds.some(role => !candidates.has(role)),
    retry: () => setRevision(current => current + 1),
  };
}
