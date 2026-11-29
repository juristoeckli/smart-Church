import type { ServiceEvent, ServicePlanTemplate } from "@smart-church/contracts";

export function templateFromServiceAgenda(event: ServiceEvent): Omit<ServicePlanTemplate, "id"> {
  return {
    name: Array.from(event.agendaTitle ?? event.title).slice(0, 160).join(""),
    positions: (event.positions ?? []).map(({ name, category, qualificationIds, swapAllowed, staffingRoleId }) => ({
      name, category, staffingRoleId, ...(swapAllowed === false ? { swapAllowed: false } : {}), qualificationIds: qualificationIds ? [...qualificationIds] : undefined,
    })),
    items: (event.timePlan ?? []).map(({ section, title, startTime, durationMinutes, notes, songId, arrangementId, position, timing }) => ({
      section, title, ...(timing ? {} : { startTime }), durationMinutes: durationMinutes === 0 && !songId ? undefined : durationMinutes,
      notes, songId, arrangementId, position, timing,
    })),
    active: true,
  };
}
