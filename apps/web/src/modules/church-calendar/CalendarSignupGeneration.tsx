import type { UserLanguage } from "@smart-church/contracts";

const rules = {
  en: {
    groups_disabled: "Registration group generation is unavailable in this location.",
    scheduling_unavailable: "Automatic creation of registration groups is unavailable in this location.",
    clear_request: "Remove signup group request",
    personal_calendar: "Registration groups can only be generated from a shared calendar.",
    inactive_group: "The group for this calendar has ended. Registration groups cannot be generated.",
    internal_appointment: "Registration groups are unavailable for internal appointments.",
    unmanaged_calendar: "You need permission to manage this calendar to generate registration groups.",
    group_permission: "You need permission to manage groups to generate registration groups.",
    existing_signup: "This appointment already has a signup link. Clear the existing link to generate a new registration group.",
  },
  de: {
    groups_disabled: "Anmeldegruppen können an diesem Standort nicht erstellt werden.",
    scheduling_unavailable: "An diesem Standort können Anmeldegruppen nicht automatisch erstellt werden.",
    clear_request: "Anfrage für Anmeldegruppen entfernen",
    personal_calendar: "Anmeldegruppen können nur in einem geteilten Kalender erstellt werden.",
    inactive_group: "Die Gruppe dieses Kalenders wurde beendet. Es können keine Anmeldegruppen erstellt werden.",
    internal_appointment: "Für interne Termine sind keine Anmeldegruppen verfügbar.",
    unmanaged_calendar: "Du benötigst die Berechtigung zur Verwaltung dieses Kalenders, um Anmeldegruppen zu erstellen.",
    group_permission: "Du benötigst die Berechtigung zur Gruppenverwaltung, um Anmeldegruppen zu erstellen.",
    existing_signup: "Dieser Termin hat bereits einen Anmeldelink. Entferne den Link, um eine neue Anmeldegruppe zu erstellen.",
  },
  fr: {
    groups_disabled: "La création de groupes d’inscription est indisponible dans ce lieu.",
    scheduling_unavailable: "La création automatique de groupes d’inscription est indisponible dans ce lieu.",
    clear_request: "Retirer la demande de groupe d’inscription",
    personal_calendar: "Les groupes d’inscription peuvent uniquement être créés depuis un calendrier partagé.",
    inactive_group: "Le groupe de ce calendrier est terminé. Les groupes d’inscription ne peuvent plus être créés.",
    internal_appointment: "Les groupes d’inscription sont indisponibles pour les rendez-vous internes.",
    unmanaged_calendar: "Vous devez pouvoir gérer ce calendrier pour créer des groupes d’inscription.",
    group_permission: "Vous devez pouvoir gérer les groupes pour créer des groupes d’inscription.",
    existing_signup: "Ce rendez-vous possède déjà un lien d’inscription. Supprimez-le pour créer un nouveau groupe d’inscription.",
  },
  it: {
    groups_disabled: "La creazione di gruppi di iscrizione non è disponibile in questa sede.",
    scheduling_unavailable: "La creazione automatica di gruppi di iscrizione non è disponibile in questa sede.",
    clear_request: "Rimuovi la richiesta del gruppo di iscrizione",
    personal_calendar: "I gruppi di iscrizione possono essere creati solo da un calendario condiviso.",
    inactive_group: "Il gruppo di questo calendario è terminato. Non è possibile creare gruppi di iscrizione.",
    internal_appointment: "I gruppi di iscrizione non sono disponibili per gli appuntamenti interni.",
    unmanaged_calendar: "Per creare gruppi di iscrizione serve il permesso di gestire questo calendario.",
    group_permission: "Per creare gruppi di iscrizione serve il permesso di gestire i gruppi.",
    existing_signup: "Questo appuntamento ha già un link di iscrizione. Rimuovilo per creare un nuovo gruppo di iscrizione.",
  },
} as const;

export type CalendarSignupGenerationReason = Exclude<keyof typeof rules.en, "existing_signup" | "scheduling_unavailable" | "clear_request">;
type Reason = CalendarSignupGenerationReason | "existing_signup" | "scheduling_unavailable";

export function calendarSignupGenerationReason({ signupGroupsAvailable, internalOnly, manageCalendar, manageGroups, linked }: {
  signupGroupsAvailable: boolean; internalOnly: boolean;
  manageCalendar: boolean; manageGroups: boolean; linked?: boolean;
}): Reason | undefined {
  if (internalOnly) return "internal_appointment";
  if (!signupGroupsAvailable) return "groups_disabled";
  if (!manageCalendar) return "unmanaged_calendar";
  if (!manageGroups) return "group_permission";
  if (linked) return "existing_signup";
}

export function CalendarSignupGenerationNote({ reason, language }: { reason: Reason; language: UserLanguage }) {
  return <p className="church-calendar-signup-generation-note wide" role="status">{rules[language][reason]}</p>;
}

const personalPrivacyCopy: Record<UserLanguage, string> = {
  en: "Generated groups use a generic name in Groups. Only you can see the appointment in your personal calendar.",
  de: "Erstellte Gruppen erhalten in Gruppen einen allgemeinen Namen. Nur du siehst den Termin in deinem persönlichen Kalender.",
  fr: "Les groupes créés portent un nom générique dans Groupes. Vous seul pouvez voir le rendez-vous dans votre calendrier personnel.",
  it: "In Gruppi, i gruppi creati usano un nome generico. Solo tu puoi vedere l’appuntamento nel tuo calendario personale.",
};

export function CalendarPersonalSignupPrivacy({ language }: { language: UserLanguage }) {
  return <small>{personalPrivacyCopy[language]}</small>;
}

export function clearSignupGroupRequestLabel(language: UserLanguage) {
  return rules[language].clear_request;
}

const internalSkipped = {
  en: (count: number) => `${count} internal ${count === 1 ? "occurrence" : "occurrences"} skipped.`,
  de: (count: number) => `${count} ${count === 1 ? "interner Termin ausgelassen." : "interne Termine ausgelassen."}`,
  fr: (count: number) => `${count} ${count === 1 ? "occurrence interne ignorée." : "occurrences internes ignorées."}`,
  it: (count: number) => `${count} ${count === 1 ? "occorrenza interna ignorata." : "occorrenze interne ignorate."}`,
};

type SignupGenerationResult = { created: number; alreadyLinked: number; skippedCancelled: number; skippedInternal?: number };
const summaries = {
  en: ({ created, alreadyLinked, skippedCancelled }: SignupGenerationResult) =>
    `${created} registration groups created. ${alreadyLinked} occurrences already linked. ${skippedCancelled} cancelled occurrences skipped.`,
  de: ({ created, alreadyLinked, skippedCancelled }: SignupGenerationResult) =>
    `Anmeldegruppen erstellt: ${created}. Bereits verknüpfte Termine: ${alreadyLinked}. Abgesagte Termine ausgelassen: ${skippedCancelled}.`,
  fr: ({ created, alreadyLinked, skippedCancelled }: SignupGenerationResult) =>
    `Groupes d’inscription créés : ${created}. Occurrences déjà liées : ${alreadyLinked}. Occurrences annulées ignorées : ${skippedCancelled}.`,
  it: ({ created, alreadyLinked, skippedCancelled }: SignupGenerationResult) =>
    `Gruppi di iscrizione creati: ${created}. Occorrenze già collegate: ${alreadyLinked}. Occorrenze annullate ignorate: ${skippedCancelled}.`,
};

export function signupGenerationNotice(language: UserLanguage, result: SignupGenerationResult) {
  return summaries[language](result) + (result.skippedInternal === undefined ? "" : " " + internalSkipped[language](result.skippedInternal));
}
