import { useEffect, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";

type Note = { itemId: string; category: string; categoryKey?: string; note: string };
type Payload = { columns?: { key: string; label: string }[]; notes: Note[]; importedNotes?: Note[] };

export function useLiveTeamNotes(event: ServiceEvent, departmentId: string, visible: boolean) {
  const [snapshot, setSnapshot] = useState<{ scope: string; data?: Payload }>();
  const scope = visible && !event.cancelledAt && event.timePlan?.some(i => i.agendaItemId && !i.songRestricted && !i.isSectionHeading)
    ? JSON.stringify([departmentId, event.id, event.sharedAgendaSourceId]) : "";
  useEffect(() => {
    setSnapshot(undefined);
    if (!scope) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const result = await fetch("/api/events/" + encodeURIComponent(event.id) + "/agenda-group-notes", {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        const data: Payload | undefined = result.ok ? await result.json() : undefined;
        if (!controller.signal.aborted) setSnapshot({ scope, data: Array.isArray(data?.notes) ? data : undefined });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ scope });
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 30000);
    }
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [scope, event.id, departmentId]);

  const data = snapshot?.scope === scope ? snapshot.data : undefined;
  return {
    unavailable: Boolean(scope && snapshot?.scope === scope && !data),
    forItem(id?: string) {
      if (!id || !data) return [];
      const local = data.notes.filter(n => n.itemId === id);
      const selected = data.columns?.flatMap(column => local
        .filter(n => (n.categoryKey ?? n.category.toLowerCase()) === column.key)
        .map(n => ({ ...n, category: column.label }))) ?? local;
      return [...selected, ...(data.importedNotes ?? []).filter(n => n.itemId === id)].filter(n => n.note.trim());
    },
  };
}
