import { useEffect, useState } from "react";

type Status = { kind: "checking" | "failed" } | { kind: "ready"; absent: boolean; overlap: boolean };

export function useStaffingAvailability(departmentId: string, eventId: string, contactId: string | undefined, attempt = 0): Status | undefined {
  const key = departmentId + ":" + eventId + ":" + contactId + ":" + attempt;
  const [result, setResult] = useState<{ key: string; status: Status }>();
  useEffect(() => {
    if (!contactId) return;
    const controller = new AbortController();
    setResult({ key, status: { kind: "checking" } });
    const deadline = window.setTimeout(() => {
      setResult({ key, status: { kind: "failed" } });
      controller.abort();
    }, 8000);
    const endpoint = "/api/events/" + encodeURIComponent(eventId) + "/staffing-availability/" + encodeURIComponent(contactId);
    void fetch(endpoint, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const { absent, overlap } = await response.json();
      if (typeof absent !== "boolean" || typeof overlap !== "boolean") throw new Error();
      if (!controller.signal.aborted) setResult({ key, status: { kind: "ready", absent, overlap } });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, status: { kind: "failed" } });
    }).finally(() => window.clearTimeout(deadline));
    return () => {
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [departmentId, eventId, contactId, key]);
  if (!contactId) return undefined;
  return result?.key === key ? result.status : { kind: "checking" };
}
