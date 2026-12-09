import { useId, useLayoutEffect, useRef, useState } from "react";
import { Info, Repeat2, X } from "lucide-react";
import { safeEventDescriptionLink, type EventDescriptionReference, type UserLanguage } from "@smart-church/contracts";
import { EventDescription } from "../../EventDescription";
import { useEventDescriptionReferences } from "../../EventDescriptionReferences";
import { calendarRecurrenceLabel } from "./CalendarRecurrenceMark";
import "./calendar-appointment-preview.css";

type PreviewProps = {
  departmentId: string;
  appointment: {
    title: string;
    displayTitle?: string;
    subtitle?: string;
    calendarName: string;
    place?: string;
    description?: string;
    descriptionMarkdown?: string | null;
    recurrence?: object | null;
    tags: string[];
    url?: string;
  };
  date: string;
  time: string;
  language: UserLanguage;
  tagLabels?: ReadonlyMap<string, string>;
  onOpenReference?: (reference: EventDescriptionReference) => void;
};

const previewText = {
  en: { preview: "Preview {title}", close: "Close", date: "Date", time: "Time", calendar: "Calendar", place: "Location", tags: "Tags", website: "Appointment website" },
  de: { preview: "Vorschau für {title}", close: "Schliessen", date: "Datum", time: "Zeit", calendar: "Kalender", place: "Ort", tags: "Schlagwörter", website: "Website zum Termin" },
  fr: { preview: "Afficher un aperçu de {title}", close: "Fermer", date: "Date", time: "Heure", calendar: "Calendrier", place: "Lieu", tags: "Étiquettes", website: "Site web du rendez-vous" },
  it: { preview: "Anteprima di {title}", close: "Chiudi", date: "Data", time: "Ora", calendar: "Calendario", place: "Luogo", tags: "Etichette", website: "Sito web dell’appuntamento" },
};

export function CalendarAppointmentPreview(props: PreviewProps) {
  const { appointment, departmentId, language, onOpenReference } = props;
  const title = appointment.displayTitle ?? appointment.title;
  const label = previewText[language].preview.replace("{title}", () => title);
  const [openDepartmentId, setOpenDepartmentId] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const open = openDepartmentId === departmentId;
  if (openDepartmentId !== undefined && !open) setOpenDepartmentId(undefined);

  return <>
    <button ref={trigger} type="button" className="church-calendar-preview-trigger" aria-label={label}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dialogId : undefined} title={label}
      onClick={() => setOpenDepartmentId(departmentId)}>
      <Info size={17} aria-hidden="true" />
    </button>
    {open && <AppointmentPreviewDialog {...props} id={dialogId} onClose={() => {
      setOpenDepartmentId(undefined);
      trigger.current?.focus();
    }} onOpenReference={onOpenReference && (reference => {
      setOpenDepartmentId(undefined);
      onOpenReference(reference);
    })} />}
  </>;
}

function AppointmentPreviewDialog({ id, departmentId, appointment, date, time, language, tagLabels, onClose, onOpenReference }: PreviewProps & {
  id: string;
  onClose: () => void;
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const navigating = useRef(false);
  const label = previewText[language];
  const referenceLabels = useEventDescriptionReferences(departmentId, appointment.descriptionMarkdown);
  const website = safeEventDescriptionLink(appointment.url ?? "");
  const tagKeys = [...new Map(appointment.tags.map(tag => [tag.toLowerCase(), tag]))];
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  return <dialog ref={dialog} id={id} className="church-calendar-preview-dialog" aria-labelledby={heading}
    onClose={() => { if (!navigating.current) onClose(); }}>
    <header className="church-calendar-preview-heading">
      <div>
        <h2 id={heading} data-no-translate>{appointment.displayTitle ?? appointment.title}</h2>
        {appointment.subtitle && <p data-no-translate>{appointment.subtitle}</p>}
      </div>
      <button type="button" className="church-calendar-preview-trigger" aria-label={label.close}
        onClick={() => dialog.current?.close()}>
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    <dl className="church-calendar-preview-details">
      <div><dt>{label.date}</dt><dd>{date}</dd></div>
      <div><dt>{label.time}</dt><dd>{time}</dd></div>
      <div><dt>{label.calendar}</dt><dd data-no-translate>{appointment.calendarName}</dd></div>
      {appointment.place && <div><dt>{label.place}</dt><dd data-no-translate>{appointment.place}</dd></div>}
    </dl>
    {appointment.recurrence && <p className="church-calendar-preview-repeating">
      <Repeat2 size={16} aria-hidden="true" />{calendarRecurrenceLabel(language)}
    </p>}
    <EventDescription className="church-calendar-preview-description" source={appointment.descriptionMarkdown}
      fallback={appointment.description} referenceLabels={referenceLabels}
      onOpenReference={onOpenReference && (reference => {
        navigating.current = true;
        dialog.current?.close();
        onOpenReference(reference);
      })} />
    {website && <a className="church-calendar-preview-website" href={website} target="_blank" rel="noopener noreferrer">{label.website}</a>}
    {tagKeys.length > 0 && <ul className="church-calendar-preview-tags" aria-label={label.tags}>
      {tagKeys.map(([key, tag]) => <li key={key} data-no-translate>{tagLabels?.get(key) ?? tag}</li>)}
    </ul>}
  </dialog>;
}
