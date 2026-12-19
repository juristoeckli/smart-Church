import type { CalendarTemplateCreationSettings, CalendarTemplateTiming } from "@smart-church/contracts";
import type { AppointmentTemplateImage } from "./AppointmentImage";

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
export type AppointmentTemplate = AppointmentTemplateFields & {
  id: string; name: string; tags: string[]; responsiblePersonName?: string | null;
  creationSettings?: CalendarTemplateCreationSettings;
  image?: AppointmentTemplateImage | null;
  timing?: CalendarTemplateTiming | null;
};

export type AppointmentSignupDraft = {
  templateGroupId: string; throughDate: string; scheduled: boolean; leadDays: string;
  autoPublish: boolean; deactivateAfterDays: string;
};

type SignupSettings = NonNullable<CalendarTemplateCreationSettings["signup"]>;

export function signupDraftFromTemplate(throughDate: string, signup: SignupSettings = {}): AppointmentSignupDraft {
  return {
    throughDate, templateGroupId: signup.templateGroupId ?? "", scheduled: signup.leadDays !== undefined,
    leadDays: String(signup.leadDays ?? 14), autoPublish: signup.autoPublish === true,
    deactivateAfterDays: String(signup.deactivateAfterDays ?? ""),
  };
}

function validSignupDays(input: string) {
  const days = Number(input);
  return input.trim() !== "" && Number.isInteger(days) && days >= 0 && days <= 365;
}

export function signupSettingsFromDraft(draft: AppointmentSignupDraft): SignupSettings | undefined {
  const templateGroup = draft.templateGroupId ? { templateGroupId: draft.templateGroupId } : {};
  if (!draft.scheduled) return templateGroup;
  if (!validSignupDays(draft.leadDays) || (draft.autoPublish && draft.deactivateAfterDays && !validSignupDays(draft.deactivateAfterDays))) return undefined;
  return {
    ...templateGroup, leadDays: Number(draft.leadDays), autoPublish: draft.autoPublish,
    ...(draft.autoPublish && draft.deactivateAfterDays ? { deactivateAfterDays: Number(draft.deactivateAfterDays) } : {}),
  };
}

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
