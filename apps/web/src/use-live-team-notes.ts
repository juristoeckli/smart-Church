import { useEffect, useMemo, useState } from "react";
import { subscribeRealtime } from "./realtime";
import { indexTeamCues, noteChoices, teamSelection } from "./agenda-note-view";
import type { ServiceEvent } from "@smart-church/contracts";

type Note = { itemId: string; category: string; categoryKey?: string; note: string };
type Payload = { ownerId?: string; columns?: { key: string; label: string }[]; notes: Note[]; importedNotes?: Note[] };

function validPayload(data: Payload | undefined): data is Payload {
  const validNote = (item: Note) => item && typeof item.itemId === "string" && typeof item.category === "string"
    && typeof item.note === "string" && (item.categoryKey == null || typeof item.categoryKey === "string");
  return Array.isArray(data?.notes) && data.notes.every(validNote)
    && (data.importedNotes == null || (Array.isArray(data.importedNotes) && data.importedNotes.every(validNote)))
    && (data.columns == null || (Array.isArray(data.columns) && data.columns.every(column =>
      column && typeof column.key === "string" && typeof column.label === "string")));
}

export function useLiveTeamNotes(event: ServiceEvent, departmentId: string, visible: boolean, focus = "") {
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [snapshot, setSnapshot] = useState<{ scope: string; data?: Payload }>();
  const scope = visible && !event.cancelledAt && event.timePlan?.some(i => i.agendaItemId && !i.songRestricted && !i.isSectionHeading)
    ? JSON.stringify([departmentId, event.id, event.sharedAgendaSourceId]) : "";
  useEffect(() => {
    setSnapshot(previous => previous?.scope === scope ? previous : undefined);
    if (!scope) return;
    const controller = new AbortController();
    let timer: number;
    function resume() {
      if (!document.hidden) setRevision(value => value + 1);
    }
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    async function refresh() {
      setRefreshing(true);
      try {
        const result = await fetch("/api/events/" + encodeURIComponent(event.id) + "/agenda-group-notes", {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        const data: Payload | undefined = result.ok ? await result.json() : undefined;
        if (!controller.signal.aborted) setSnapshot({ scope, data: validPayload(data) ? data : undefined });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ scope });
      }
      if (!controller.signal.aborted) {
        setRefreshing(false);
        timer = window.setTimeout(refresh, 30000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [scope, event.id, departmentId, revision]);

  const data = snapshot?.scope === scope ? snapshot.data : undefined;
  const ownerId = data?.ownerId ?? event.sharedAgendaSourceId;
  useEffect(() => {
    if (!scope) return;
    return subscribeRealtime("core:data:changed", change => {
      if (document.hidden || (change.departmentId !== departmentId && change.departmentId !== "*")) return;
      const path = (change.payload as { path?: unknown } | undefined)?.path;
      if (typeof path !== "string") return;
      const match = /^\/api\/events\/([^/]+)\/agenda-group-notes(?:\/|$)/u.exec(path);
      if (match && (match[1] === event.id || match[1] === ownerId || match[1] === event.sharedAgendaSourceId)) {
        setRevision(value => value + 1);
      }
    });
  }, [scope, departmentId, event.id, event.sharedAgendaSourceId, ownerId]);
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
    refresh: scope ? () => setRevision(value => value + 1) : undefined, refreshing,
    choices, active: focus, missing: selection.missing, label: selection.label, loaded: Boolean(data),
    unavailable: Boolean(scope && snapshot?.scope === scope && !data),
    forItem(id?: string) {
      return id ? items.get(id) ?? [] : [];
    },
  };
}
