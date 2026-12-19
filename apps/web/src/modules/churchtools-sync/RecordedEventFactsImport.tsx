import { useState, type FormEvent } from "react";

type ImportResult = { events: number; facts: number; skipped: number };

function dateBefore(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function RecordedEventFactsImport({ departmentId, csrfToken, t }: {
  departmentId: string;
  csrfToken: string;
  t: (message: string) => string;
}) {
  const [from, setFrom] = useState(() => dateBefore(30));
  const [to, setTo] = useState(() => dateBefore(0));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");

  async function importFacts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/modules/sync/churchtools/recorded-event-facts", {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ from, to }),
      });
      const body = await response.json() as ImportResult & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not import ChurchTools event facts.");
      setResult(body);
    } catch (error) {
      setError(t(error instanceof Error ? error.message : "Could not import ChurchTools event facts."));
    } finally { setBusy(false); }
  }

  return <section className="directory-card sync-settings-card">
    <div className="directory-heading"><div>
      <h2>{t("ChurchTools event facts")}</h2>
      <p>{t("Import recorded values for linked services. Event managers can view the source values alongside locally recorded facts.")}</p>
    </div></div>
    <form onSubmit={(event) => void importFacts(event)}>
      <div className="form-row">
        <label>{t("From")}<input type="date" required value={from} max={to} disabled={busy} onChange={(event) => { setFrom(event.target.value); setResult(null); }} /></label>
        <label>{t("Through")}<input type="date" required value={to} min={from} disabled={busy} onChange={(event) => { setTo(event.target.value); setResult(null); }} /></label>
      </div>
      <button className="button button-secondary" type="submit" disabled={busy}>{t(busy ? "Importing…" : "Import event facts")}</button>
    </form>
    {error && <p className="sync-feedback sync-feedback-error" role="alert">{error}</p>}
    {result && <p role="status">{t("Imported {facts} values for {events} events. Skipped {skipped} values.")
      .replace("{facts}", String(result.facts)).replace("{events}", String(result.events)).replace("{skipped}", String(result.skipped))}</p>}
  </section>;
}
