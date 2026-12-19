import type { CreateServiceEvent, ServiceEvent, ServicePlanTemplate, ServicePosition } from "@smart-church/contracts";

type TemplateSource = Pick<ServiceEvent, "agendaTitle" | "title" | "timePlan"> & {
  positions?: ReadonlyArray<Pick<ServicePosition, "name" | "category" | "qualificationIds" | "swapAllowed" | "staffingRoleId">>;
};

export function templateFromServiceAgenda(event: TemplateSource): Omit<ServicePlanTemplate, "id"> {
  return {
    name: Array.from(event.agendaTitle ?? event.title).slice(0, 160).join(""),
    positions: (event.positions ?? []).map(({ name, category, qualificationIds, swapAllowed, staffingRoleId }) => ({
      name, category, staffingRoleId, ...(swapAllowed === false ? { swapAllowed: false } : {}), qualificationIds: qualificationIds ? [...qualificationIds] : undefined,
    })),
    items: (event.timePlan ?? []).map(({ section, title, startTime, durationMinutes, notes, songId, arrangementId, position, responsiblePositions, timing, isSectionHeading, sectionDurationSeconds }) => isSectionHeading
      ? { title, timing, isSectionHeading, sectionDurationSeconds }
      : {
          section, title, ...(timing ? {} : { startTime }), durationMinutes: durationMinutes === 0 && !songId ? undefined : durationMinutes,
          notes, songId, arrangementId, position, responsiblePositions: responsiblePositions?.slice(), timing,
        }),
    active: true,
  };
}

export function templateFromEventDraft(event: CreateServiceEvent, name: string, calendarId: string | null): Omit<ServicePlanTemplate, "id"> {
  return {
    ...templateFromServiceAgenda(event),
    name,
    calendarId,
    eventDefaults: {
      title: event.title,
      kind: event.kind,
      location: event.location,
      description: event.description,
      ...(event.descriptionMarkdown ? { descriptionMarkdown: event.descriptionMarkdown } : {}),
      ...(!event.isAllDay && event.startTime ? { startTime: event.startTime, endTime: event.endTime } : {}),
      factDefinitionIds: event.factDefinitionIds ?? null,
      builtInFactKeys: event.builtInFactKeys ?? null,
      localResponsibleContactIds: event.localResponsibleContactIds ?? [],
      delegateStaffing: event.delegateStaffing ?? false,
    },
  };
}
