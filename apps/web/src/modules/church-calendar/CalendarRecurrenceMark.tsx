import type { UserLanguage } from "@smart-church/contracts";
import { Repeat2 } from "lucide-react";

const labels: Record<UserLanguage, string> = {
  en: "Recurring appointment",
  de: "Wiederkehrender Termin",
  fr: "Rendez-vous récurrent",
  it: "Appuntamento ricorrente",
};

export function calendarRecurrenceLabel(language: UserLanguage) {
  return labels[language];
}

export function CalendarRecurrenceMark({ label }: { label: string }) {
  return <span className="church-calendar-recurrence-mark" title={label} role="img" aria-label={label}>
    <Repeat2 size="1em" aria-hidden="true" />
  </span>;
}
