import { useEffect, useState, type FormEvent } from "react";

type LegalContact = { name: string; addressLine: string; postalCode: string; city: string; country: string; email: string };
const blankContact: LegalContact = { name: "", addressLine: "", postalCode: "", city: "", country: "", email: "" };

export function ServerLegalContactSettings({ refreshCsrfToken }: { refreshCsrfToken: () => Promise<string> }) {
  const [draft, setDraft] = useState<LegalContact>(blankContact);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/public/legal-contact", { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as LegalContact & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load legal contact details.");
      if (active) setDraft({ ...blankContact, ...result });
    }).catch((error: unknown) => {
      if (active) setFeedback({ message: error instanceof Error ? error.message : "Could not load legal contact details.", error: true });
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function update<K extends keyof LegalContact>(key: K, value: LegalContact[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFeedback(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const csrfToken = await refreshCsrfToken();
      const response = await fetch("/api/admin/legal-contact", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify(draft),
      });
      const result = await response.json() as LegalContact & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save legal contact details.");
      setDraft({ ...blankContact, ...result });
      setFeedback({ message: "Legal contact details saved. They are now shown on both public legal pages.", error: false });
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Could not save legal contact details.", error: true });
    } finally { setSaving(false); }
  }

  if (loading) return <p className="server-settings-empty">Loading legal contact settings…</p>;

  return <form className="server-legal-contact-settings" onSubmit={(event) => void save(event)}>
    <div className="server-admin-panel-heading"><h3>Legal documents · responsible party</h3><p>These installation-wide details appear in the Datenschutzerklärung and Nutzungsbedingungen. Leave a field blank to omit it from the public pages.</p></div>
    <div className="server-legal-contact-grid">
      <label>Legal name<input value={draft.name} maxLength={200} onChange={(event) => update("name", event.target.value)} autoComplete="organization" /></label>
      <label>Street and number<input value={draft.addressLine} maxLength={240} onChange={(event) => update("addressLine", event.target.value)} autoComplete="street-address" /></label>
      <label>Postal code<input value={draft.postalCode} maxLength={30} onChange={(event) => update("postalCode", event.target.value)} autoComplete="postal-code" /></label>
      <label>City<input value={draft.city} maxLength={120} onChange={(event) => update("city", event.target.value)} autoComplete="address-level2" /></label>
      <label>Country<input value={draft.country} maxLength={100} onChange={(event) => update("country", event.target.value)} autoComplete="country-name" /></label>
      <label>Privacy contact email<input type="email" value={draft.email} maxLength={254} onChange={(event) => update("email", event.target.value)} autoComplete="email" /></label>
    </div>
    {feedback && <p className={`user-access-feedback ${feedback.error ? "user-access-feedback-error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
    <div className="form-actions"><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save legal contact"}</button></div>
  </form>;
}
