import { useEffect, useMemo, useState } from "react";
import { indexTeamCues, noteChoices, teamSelection } from "./agenda-note-view";
import type { ServiceEvent } from "@smart-church/contracts";

type Note = { itemId: string; category: string; categoryKey?: string; note: string };
type Payload = { columns?: { key: string; label: string }[]; notes: Note[]; importedNotes?: Note[] };

export function useLiveTeamNotes(event: ServiceEvent, departmentId: string, visible: boolean, focus = "") {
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
  const { choices, selection, items } = useMemo(() => {
    const columns = data?.columns ?? [...new Map((data?.notes ?? []).map(n => {
      const key = n.categoryKey ?? n.category.toLowerCase();
      return [key, { key, label: n.category }];
    })).values()];
    const imported = [...new Set((data?.importedNotes ?? []).map(n => n.category))].sort((a,b) => a.localeCompare(b));
    const choices = noteChoices(columns, imported);
    const selection = teamSelection(choices, focus);
    const items = indexTeamCues(choices, focus, data?.notes ?? [], data?.importedNotes ?? []);
    return { choices, selection, items };
  }, [data, focus]);
  return {
    choices, active: focus, missing: selection.missing, label: selection.label, loaded: Boolean(data),
    unavailable: Boolean(scope && snapshot?.scope === scope && !data),
    forItem(id?: string) {
      return id ? items.get(id) ?? [] : [];
    },
  };
}
