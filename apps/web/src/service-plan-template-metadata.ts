import { useEffect, useState } from "react";

type TemplateCalendar = { id: string; name: string };
type CalendarRead = { departmentId: string; calendars: TemplateCalendar[]; failed: boolean };

export function useAgendaTemplateCalendars(departmentId: string, enabled: boolean) {
  const [result, setResult] = useState<CalendarRead>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled || !departmentId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/service-plan-templates/calendar-choices", {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const calendars: TemplateCalendar[] = await response.json();
        if (!Array.isArray(calendars)) throw new Error();
        if (!controller.signal.aborted) setResult({ departmentId, calendars, failed: false });
      } catch {
        if (!controller.signal.aborted) setResult({ departmentId, calendars: [], failed: true });
      }
    })();
    return () => controller.abort();
  }, [departmentId, enabled, revision]);
  const current = result?.departmentId === departmentId ? result : undefined;
  return { calendars: current?.calendars ?? [], loading: enabled && !current, failed: current?.failed === true,
    retry: () => setRevision(value => value + 1) };
}

export function serviceTemplatesForCalendar<Template extends { calendarId?: string | null }>(
  templates: readonly Template[], calendarId?: string | null,
) {
  return templates.filter(template => !template.calendarId || template.calendarId === calendarId);
}

export function serviceTemplateLabel(template: { name: string; sermonSeries?: string }) {
  return template.sermonSeries ? template.name + " · " + template.sermonSeries : template.name;
}
