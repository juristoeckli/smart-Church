import { useEffect, useId, useRef } from "react";
import { Info, X } from "lucide-react";
import type { EventDescriptionReference, UserLanguage } from "@smart-church/contracts";
import { EventDescription } from "../../EventDescription";
import { useEventDescriptionReferences } from "../../EventDescriptionReferences";

type TagSource = { description: string; descriptionMarkdown?: string | null };
type TagDescriptionProps = {
  departmentId: string;
  tag: TagSource;
  onOpenReference?: (reference: EventDescriptionReference) => void;
};

const tagText = {
  en: { view: "View description for {tag}", close: "Close" },
  de: { view: "Beschreibung zu {tag} anzeigen", close: "Schliessen" },
  fr: { view: "Voir la description de {tag}", close: "Fermer" },
  it: { view: "Visualizza la descrizione di {tag}", close: "Chiudi" },
};

export function hasCalendarTagDescription(tag?: TagSource) {
  return Boolean(tag?.description.trim() || tag?.descriptionMarkdown?.trim());
}

export function CalendarTagDescription({ departmentId, tag, onOpenReference }: TagDescriptionProps) {
  const referenceLabels = useEventDescriptionReferences(departmentId, tag.descriptionMarkdown);
  return <EventDescription source={tag.descriptionMarkdown} fallback={tag.description}
    className="church-calendar-tag-description" referenceLabels={referenceLabels} onOpenReference={onOpenReference} />;
}

export function CalendarTagDescriptionButton({ name, language, iconOnly = false, onOpen }: {
  name: string; language: UserLanguage; iconOnly?: boolean; onOpen: () => void;
}) {
  const label = tagText[language].view.replace("{tag}", name);
  return <button type="button" className={iconOnly ? "church-calendar-tag-info" : "church-calendar-tag-badge church-calendar-tag-button"}
    aria-label={label} aria-haspopup="dialog" title={iconOnly ? label : undefined} onClick={onOpen}>
    {iconOnly ? <Info aria-hidden="true" size={15} /> : <span data-no-translate>{name}</span>}
  </button>;
}

export function CalendarTagDescriptionDialog({ departmentId, tag, language, onClose, onOpenReference }: Omit<TagDescriptionProps, "tag"> & {
  tag: TagSource & { name: string }; language: UserLanguage; onClose: () => void;
}) {
  const heading = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return <dialog ref={dialogRef} className="church-calendar-modal church-calendar-tag-dialog" aria-labelledby={heading} onClose={onClose}>
    <header>
      <h2 id={heading} data-no-translate>{tag.name}</h2>
      <button type="button" className="icon-button" aria-label={tagText[language].close} onClick={() => dialogRef.current?.close()}>
        <X aria-hidden="true" size={18} />
      </button>
    </header>
    <CalendarTagDescription departmentId={departmentId} tag={tag} onOpenReference={onOpenReference} />
  </dialog>;
}
