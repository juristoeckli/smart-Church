import { useId } from "react";
import type { UserLanguage } from "@smart-church/contracts";

export type CalendarSignupTemplate = { id: string; name: string; memberCount?: number };

const copy = {
  en: {
    label: "Registration group template", scheduled: "Scheduled registration group template", blank: "Start with an empty group",
    saved: "Saved group template", one: "member", many: "members",
    help: "Copies registration settings, any form questions, and active or paused memberships. Each new group starts with a fresh waitlist.",
  },
  de: {
    label: "Vorlage für Anmeldegruppen", scheduled: "Vorlage für geplante Anmeldegruppen", blank: "Mit einer leeren Gruppe starten",
    saved: "Gespeicherte Gruppenvorlage", one: "Mitglied", many: "Mitglieder",
    help: "Übernimmt die Anmeldeeinstellungen, vorhandene Formularfragen und aktive oder pausierte Mitgliedschaften. Jede neue Gruppe beginnt mit einer leeren Warteliste.",
  },
  fr: {
    label: "Modèle de groupe d’inscription", scheduled: "Modèle de groupe d’inscription planifié", blank: "Commencer avec un groupe vide",
    saved: "Modèle de groupe enregistré", one: "membre", many: "membres",
    help: "Copie les paramètres d’inscription, les éventuelles questions du formulaire et les adhésions actives ou en pause. Chaque nouveau groupe commence avec une liste d’attente vide.",
  },
  it: {
    label: "Modello di gruppo di iscrizione", scheduled: "Modello di gruppo di iscrizione programmato", blank: "Inizia con un gruppo vuoto",
    saved: "Modello di gruppo salvato", one: "membro", many: "membri",
    help: "Copia le impostazioni di iscrizione, le eventuali domande del modulo e le adesioni attive o sospese. Ogni nuovo gruppo parte con una lista di attesa vuota.",
  },
} as const;

export function CalendarSignupTemplatePicker({ templates, value, onChange, language, scheduled = false, disabled }: {
  templates: readonly CalendarSignupTemplate[]; value: string; onChange: (value: string) => void;
  language: UserLanguage; scheduled?: boolean; disabled?: boolean;
}) {
  const id = useId();
  if (!templates.length && !value) return null;
  const strings = copy[language];
  const number = new Intl.NumberFormat(language);
  return <div className="church-calendar-signup-template">
    <label>{scheduled ? strings.scheduled : strings.label}
      <select value={value} disabled={disabled} aria-describedby={id} onChange={(event) => onChange(event.target.value)}>
        <option value="">{strings.blank}</option>
        {value && !templates.some(({ id }) => id === value) && <option value={value}>{strings.saved}</option>}
        {templates.map(({ id, name, memberCount }) => <option key={id} value={id}>
          {typeof memberCount === "number" && Number.isSafeInteger(memberCount) && memberCount >= 0
            ? `${name} · ${number.format(memberCount)} ${memberCount === 1 ? strings.one : strings.many}` : name}
        </option>)}
      </select>
    </label>
    <small id={id}>{strings.help}</small>
  </div>;
}
