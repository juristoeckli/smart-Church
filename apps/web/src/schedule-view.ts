export type ScheduleView = "list" | "month" | "attendance" | "workload" | "roster";

export function allowedScheduleView(value: string | null, canManage: boolean): ScheduleView {
  if (value === "list" || value === "month" || value === "attendance") return value;
  if (canManage && (value === "roster" || value === "workload")) return value;
  return "month";
}

function key(accountId: string, departmentId: string) {
  return "smart-church:schedule-view:" + JSON.stringify([accountId, departmentId]);
}

export function readScheduleView(accountId: string | undefined, departmentId: string, canManage: boolean) {
  if (!accountId || !departmentId) return "month";
  try {
    return allowedScheduleView(window.sessionStorage.getItem(key(accountId, departmentId)), canManage);
  } catch {
    return "month";
  }
}

export function rememberScheduleView(accountId: string | undefined, departmentId: string, view: ScheduleView) {
  if (!accountId || !departmentId) return;
  try {
    window.sessionStorage.setItem(key(accountId, departmentId), view);
  } catch {
    // Private browsing can disable storage. The current view still works in React.
  }
}
