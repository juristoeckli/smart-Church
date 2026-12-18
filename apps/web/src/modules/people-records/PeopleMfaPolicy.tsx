import { useEffect, useRef, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { mfaText } from "../../mfa-copy";
import "./people-mfa.css";

export type DirectoryMfaStatus = "enabled" | "not_enabled" | "no_account";
export type PersonMfaFields = { mfaStatus?: DirectoryMfaStatus; mfaRequired?: boolean; mfaPersonRequired?: boolean; mfaPolicyRevision?: number };
export type MfaPolicySelection = { contactId: string; expectedRevision: number };

export function personMfaLabel(person: PersonMfaFields, language: UserLanguage): string | undefined {
  if (!person.mfaStatus) return undefined;
  const status = mfaText(language, person.mfaStatus === "enabled" ? "enabled" : person.mfaStatus === "not_enabled" ? "peopleMfaNotEnabled" : "peopleMfaNoAccount");
  const policy = person.mfaPersonRequired && person.mfaStatus === "no_account" ? "peopleMfaLinkRequired"
    : person.mfaPersonRequired ? "personRequirement" : person.mfaRequired ? "adminRequired" : null;
  return policy ? status + " · " + mfaText(language, policy) : status;
}

export function PeopleMfaPolicyDialog({ language, people, required, allowClearSelection, onApply, onClose }: {
  language: UserLanguage;
  people: MfaPolicySelection[];
  required: boolean;
  allowClearSelection: boolean;
  onApply: (people: MfaPolicySelection[], required: boolean, clearSelection: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [clearSelection, setClearSelection] = useState(allowClearSelection);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = mfaText(language, required ? "peopleForceMfa" : "peopleRemoveMfa");
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function apply() {
    if (busy || !people.length || people.length > 500) return;
    setBusy(true);
    setError("");
    try {
      await onApply(people, required, clearSelection);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : mfaText(language, "operationFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="people-mfa-dialog" aria-label={title} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <h3>{title}</h3>
    <p>{mfaText(language, "peopleMfaSelected").replace("{count}", String(people.length))}</p>
    <p>{mfaText(language, required ? "peopleForceMfaHelp" : "peopleRemoveMfaHelp")}</p>
    {allowClearSelection && <label className="people-mfa-check"><input type="checkbox" checked={clearSelection} disabled={busy} onChange={event => setClearSelection(event.target.checked)} />{mfaText(language, "peopleMfaClearSelection")}</label>}
    {error && <p role="alert">{error}</p>}
    <footer className="people-mfa-actions">
      <button type="button" disabled={busy} onClick={onClose}>{mfaText(language, "cancel")}</button>
      <button type="button" className="button button-primary" disabled={busy || !people.length || people.length > 500} onClick={() => void apply()}>{busy ? mfaText(language, "working") : title}</button>
    </footer>
  </dialog>;
}
