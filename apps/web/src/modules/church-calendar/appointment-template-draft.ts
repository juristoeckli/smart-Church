export type AppointmentTemplateFields = {
  title: string;
  subtitle: string;
  description: string;
  descriptionMarkdown?: string | null;
  place: string;
  url: string;
  internalOnly: boolean;
  responsibleContactId?: string | null;
};
export type AppointmentTemplate = AppointmentTemplateFields & { id: string; name: string; tags: string[]; responsiblePersonName?: string | null };

export function applyAppointmentTemplate<T extends AppointmentTemplateFields & { tags: string }>(
  draft: T, template: AppointmentTemplate, canApplyContact = false,
): T {
  const { title, subtitle, description, descriptionMarkdown, place, url, internalOnly, tags } = template;
  return {
    ...draft, title, subtitle, description, descriptionMarkdown: descriptionMarkdown ?? null, place, url,
    internalOnly: draft.internalOnly || internalOnly,
    tags: tags.join(", "),
    ...(canApplyContact && template.responsibleContactId !== undefined ? { responsibleContactId: template.responsibleContactId ?? "" } : {}),
  };
}
