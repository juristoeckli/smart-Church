import { useEffect, useState, type FormEvent } from "react";
import type { Contact, ServiceQualificationVerification } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";

type VerificationInput = Pick<ServiceQualificationVerification, "issuer" | "reference">;
type VerificationLookup = Record<string, ServiceQualificationVerification>;

export function VolunteerQualificationVerification({ departmentId, csrfToken, qualificationId, active, contacts, contactIds, onChanged }: {
  departmentId: string;
  csrfToken: string;
  qualificationId: string;
  active: boolean;
  contacts: Contact[];
  contactIds: string[];
  onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [contactId, setContactId] = useState("");
  const [verifications, setVerifications] = useState<VerificationLookup | null>(null);
  const [readError, setReadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const base = "/api/events/volunteer-qualifications/" + qualificationId;
  const volunteers = contacts.filter(person => contactIds.includes(person.id));
  const person = volunteers.find(item => item.id === contactId);
  const verification = person && verifications?.[person.id];
  const canEdit = active && !!person && !person.archivedAt && person.status === "member";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReadError("");
    void fetch(base + "/verifications", { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as { error?: string; verifications?: VerificationLookup };
        if (!response.ok || !result.verifications) throw new Error(result.error ?? "Could not load qualification verification.");
        if (!controller.signal.aborted) setVerifications(result.verifications);
      }).catch((error: Error) => { if (!controller.signal.aborted) setReadError(error.message); });
    return () => controller.abort();
  }, [base, departmentId, open, revision]);

  async function change(next: VerificationInput | null) {
    if (!canEdit || saving || !verifications) return;
    setSaving(true);
    setMessage("");
    setSaveError("");
    try {
      const response = await fetch(`${base}/volunteers/${contactId}/verification`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ previousVerifiedAt: verification?.verifiedAt ?? null, verification: next }),
      });
      const result = await response.json() as { error?: string; verification?: ServiceQualificationVerification | null };
      if (!response.ok) throw new Error(result.error ?? "Could not save qualification verification.");
      const { [contactId]: _previous, ...remaining } = verifications;
      const saved = result.verification;
      setVerifications(saved ? { ...remaining, [contactId]: saved } : remaining);
      setMessage(saved ? "Qualification verified." : "Verification cleared.");
      await onChanged();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save qualification verification.");
    } finally { setSaving(false); }
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    void change({ issuer: String(input.get("issuer") ?? "").trim(), reference: String(input.get("reference") ?? "").trim() });
  }

  if (!volunteers.length) return null;
  return <details className="qualification-verification" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Credential verification</summary>
    {open && <>
      {readError && <p role="alert">{readError}</p>}
      {!verifications && !readError && <p role="status">Loading credential verification…</p>}
      {verifications && <>
        <label>Volunteer<select value={contactId} disabled={saving} onChange={(event) => {
          setContactId(event.currentTarget.value); setMessage(""); setSaveError("");
        }}>
          <option value="">Choose a volunteer</option>
          {volunteers.map(item => <option key={item.id} value={item.id}>{item.firstName} {item.lastName}</option>)}
        </select></label>
        {person && <>
          {verification && <p>Verified by {verification.reviewer} · {formatUserDate(verification.verifiedAt, true)}</p>}
          {!canEdit && verification && <p>{verification.issuer ? verification.issuer + " · " : ""}{verification.reference}</p>}
          {canEdit && <form key={contactId + ":" + (verification?.verifiedAt ?? "")} onSubmit={verify}>
            <label>Issuer<input name="issuer" maxLength={120} defaultValue={verification?.issuer} /></label>
            <label>Evidence reference<input name="reference" required maxLength={240} defaultValue={verification?.reference} />
              <small>Use a certificate number or a reference to the evidence reviewed.</small>
            </label>
            <div className="form-actions">
              {verification && <button className="button button-secondary" type="button" disabled={saving} onClick={() => void change(null)}>Clear verification</button>}
              <button className="button button-primary" type="submit" disabled={saving}>{verification ? "Update verification" : "Verify qualification"}</button>
            </div>
          </form>}
        </>}
        {message && <p role="status">{message}</p>}
        {saveError && <div role="alert"><p>{saveError}</p><button className="button button-secondary" type="button" onClick={() => {
          setSaveError(""); setVerifications(null); setRevision((current) => current + 1);
        }}>Reload verification</button></div>}
      </>}
    </>}
  </details>;
}
