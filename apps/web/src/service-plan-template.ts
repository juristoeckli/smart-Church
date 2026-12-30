import type { CreateServiceEvent, ServiceEvent, ServicePlanTemplate, ServicePosition } from "@smart-church/contracts";

type DraftSettings = Pick<ServiceEvent, "factDefinitionIds" | "builtInFactKeys"> & {
  localResponsibleContactIds: string[];
  delegateStaffing: boolean;
};

export function templateDraftSettings(current: DraftSettings, defaults: ServicePlanTemplate["eventDefaults"],
  contacts: readonly { id: string; archivedAt?: string | null }[]): DraftSettings {
  if (!defaults) return current;
  const next = { ...current };
  if (defaults.factDefinitionIds !== undefined) next.factDefinitionIds = defaults.factDefinitionIds;
  if (defaults.builtInFactKeys !== undefined) next.builtInFactKeys = defaults.builtInFactKeys;
  if (defaults.localResponsibleContactIds !== undefined) {
    const active = new Set(contacts.filter(contact => !contact.archivedAt).map(contact => contact.id));
    next.localResponsibleContactIds = [...new Set(defaults.localResponsibleContactIds)].filter(id => active.has(id));
    // A different set of administrators must not inherit permission from a previous draft.
    next.delegateStaffing = next.localResponsibleContactIds.length > 0 && defaults.delegateStaffing === true;
  } else if (defaults.delegateStaffing !== undefined) {
    next.delegateStaffing = defaults.delegateStaffing;
  }
  return next;
}

/** Keep existing slots in place so saved responses and guest assignments stay attached. */
export function templateRoster(current: ServicePosition[], slots: ServicePlanTemplate["positions"], editing: boolean) {
  if (!slots.length) return current;
  const preserve = editing || current.some(row => row.contactId || row.guestAssigneeName?.trim());
  const result = preserve ? [...current] : [];
  const matched = new Map<number, number>();
  const key = (value: string) => value.trim().normalize("NFC").toLowerCase();
  // A generic slot can move to another compatible row to leave room for
  // a specific team or role. Only the matching changes, never the roster.
  function match(index: number, visited: Set<number>): boolean {
    const slot = slots[index];
    const category = key(slot.category ?? "");
    return current.some((row, i) => {
      if (visited.has(i) || key(row.name) !== key(slot.name) ||
          (slot.staffingRoleId && row.staffingRoleId !== slot.staffingRoleId) ||
          (slot.swapAllowed === false && row.swapAllowed !== false) ||
          slot.qualificationIds?.some(id => !row.qualificationIds?.includes(id)) ||
          (category && key(row.category ?? "") !== category)) return false;
      visited.add(i);
      const previous = matched.get(i);
      if (previous !== undefined && !match(previous, visited)) return false;
      matched.set(i, index);
      return true;
    });
  }
  if (preserve) {
    const specificity = (slot: typeof slots[number]) => Number(Boolean(slot.staffingRoleId)) + Number(Boolean(slot.category?.trim())) +
      Number(slot.swapAllowed === false) + (slot.qualificationIds?.length ?? 0);
    const order = slots.map((_, index) => index).sort((a, b) => specificity(slots[b]) - specificity(slots[a]));
    for (const index of order) match(index, new Set());
  }
  const covered = new Set(matched.values());
  for (const [index, slot] of slots.entries()) {
    if (covered.has(index)) continue;
    result.push({ name: slot.name, staffingRoleId: slot.staffingRoleId,
      ...(slot.category?.trim() ? { category: slot.category.trim() } : {}),
      ...(slot.swapAllowed === false ? { swapAllowed: false } : {}),
      ...(slot.qualificationIds?.length ? { qualificationIds: [...slot.qualificationIds] } : {}) });
  }
  return result;
}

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
