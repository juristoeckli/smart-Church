import { useEffect, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { subscribeRealtime } from "../../realtime";
import "./privacy-guardian-authorizations.css";

type Reason = "verified" | "revoked" | "membership_removed" | "merged";
type Guardian = { guardianUserId: string; guardianName: string; revision: number; active: boolean; reason: Reason; updatedAt: string; actorUserId: string | null };
type Candidate = { guardianUserId: string; guardianName: string; username: string };
type History = { id: string; guardianUserId: string; guardianName: string; originalChildContactId: string; revision: number; active: boolean; reason: Reason; recordedAt: string; actorUserId: string | null; actorName: string | null };
type Result = {
  canAuthorize: boolean; archived: boolean; linked: boolean; validBirthDate: boolean;
  authorizations: Guardian[]; candidates: Candidate[]; candidateTotal: number; history: History[]; historyTotal: number; pageSize: number;
};

const copy = {
  en: {
    title: "Verified guardians for privacy consent", description: "Verify which existing account may give privacy consent for this minor. Each authorization is scoped to this location and does not grant other access.",
    none: "No guardian authorizations recorded.", active: "Active", inactive: "Inactive", verified: "Verified", revoked: "Revoked", membership_removed: "Guardian left location", merged: "Profile merged",
    select: "Eligible guardian account", choose: "Select account", search: "Find guardian account", searchButton: "Search", noCandidates: "No eligible accounts match.",
    confirm: "I have verified that the selected account holder is authorized to provide privacy consent for this child.", grant: "Verify guardian", revoke: "Revoke authorization",
    linked: "New authorizations are available for minor People contacts without an account. Existing authorizations can be revoked.",
    archived: "Archived people cannot receive new authorizations.", birth: "Record a valid birth date before verifying a guardian.", age: "This person has reached the configured age for independent consent.",
    history: "Authorization history", updated: "Updated", by: "By", revision: "Revision", system: "System or unavailable account", previous: "Previous", next: "Next",
    loading: "Loading…", reload: "Reload", error: "Could not load or save guardian authorizations.", saved: "Authorization saved.",
  },
  de: {
    title: "Bestätigte Sorgeberechtigte für Datenschutzeinwilligungen", description: "Bestätige, welches bestehende Konto für diese minderjährige Person einwilligen darf. Jede Berechtigung gilt nur für diesen Standort und gewährt keinen weiteren Zugriff.",
    none: "Keine Berechtigungen erfasst.", active: "Aktiv", inactive: "Inaktiv", verified: "Bestätigt", revoked: "Widerrufen", membership_removed: "Standortmitgliedschaft entfernt", merged: "Profile zusammengeführt",
    select: "Geeignetes Sorgeberechtigtenkonto", choose: "Konto auswählen", search: "Konto suchen", searchButton: "Suchen", noCandidates: "Keine geeigneten Konten gefunden.",
    confirm: "Ich habe geprüft, dass die ausgewählte Person berechtigt ist, für dieses Kind in die Datenverarbeitung einzuwilligen.", grant: "Berechtigung bestätigen", revoke: "Berechtigung widerrufen",
    linked: "Neue Berechtigungen sind für minderjährige Personen ohne Konto möglich. Bestehende Berechtigungen können widerrufen werden.",
    archived: "Archivierte Personen können keine neuen Berechtigungen erhalten.", birth: "Erfasse vor der Bestätigung ein gültiges Geburtsdatum.", age: "Diese Person hat das eingestellte Mindestalter für eigene Einwilligung erreicht.",
    history: "Berechtigungsverlauf", updated: "Aktualisiert", by: "Von", revision: "Version", system: "System oder nicht verfügbares Konto", previous: "Zurück", next: "Weiter",
    loading: "Wird geladen…", reload: "Neu laden", error: "Berechtigungen konnten nicht geladen oder gespeichert werden.", saved: "Berechtigung gespeichert.",
  },
  fr: {
    title: "Représentants vérifiés pour le consentement aux données", description: "Vérifiez quel compte existant peut consentir pour cette personne mineure. L’autorisation est limitée à ce lieu et ne confère aucun autre accès.",
    none: "Aucune autorisation enregistrée.", active: "Active", inactive: "Inactive", verified: "Vérifiée", revoked: "Révoquée", membership_removed: "Adhésion au lieu supprimée", merged: "Profils fusionnés",
    select: "Compte éligible", choose: "Choisir un compte", search: "Rechercher un compte", searchButton: "Rechercher", noCandidates: "Aucun compte éligible.",
    confirm: "J’ai vérifié que le titulaire du compte sélectionné est habilité à consentir pour cet enfant.", grant: "Vérifier le représentant", revoke: "Révoquer l’autorisation",
    linked: "Les nouvelles autorisations sont réservées aux personnes mineures sans compte. Les autorisations existantes peuvent être révoquées.",
    archived: "Les personnes archivées ne peuvent recevoir de nouvelles autorisations.", birth: "Renseignez une date de naissance valide avant la vérification.", age: "Cette personne a atteint l’âge configuré pour consentir elle-même.",
    history: "Historique des autorisations", updated: "Mis à jour", by: "Par", revision: "Version", system: "Système ou compte indisponible", previous: "Précédent", next: "Suivant",
    loading: "Chargement…", reload: "Recharger", error: "Impossible de charger ou d’enregistrer les autorisations.", saved: "Autorisation enregistrée.",
  },
  it: {
    title: "Tutori verificati per il consenso sulla privacy", description: "Verifica quale account esistente può dare il consenso per questa persona minore. Ogni autorizzazione è limitata alla sede e non concede altri accessi.",
    none: "Nessuna autorizzazione registrata.", active: "Attiva", inactive: "Inattiva", verified: "Verificata", revoked: "Revocata", membership_removed: "Appartenenza alla sede rimossa", merged: "Profili uniti",
    select: "Account del tutore idoneo", choose: "Seleziona account", search: "Cerca account", searchButton: "Cerca", noCandidates: "Nessun account idoneo trovato.",
    confirm: "Ho verificato che il titolare dell’account selezionato è autorizzato a dare il consenso per questo minore.", grant: "Verifica tutore", revoke: "Revoca autorizzazione",
    linked: "Le nuove autorizzazioni sono disponibili per i minori senza account. Le autorizzazioni esistenti possono essere revocate.",
    archived: "Le persone archiviate non possono ricevere nuove autorizzazioni.", birth: "Registra una data di nascita valida prima della verifica.", age: "Questa persona ha raggiunto l’età prevista per il consenso autonomo.",
    history: "Cronologia delle autorizzazioni", updated: "Aggiornato", by: "Da", revision: "Versione", system: "Sistema o account non disponibile", previous: "Indietro", next: "Avanti",
    loading: "Caricamento…", reload: "Ricarica", error: "Impossibile caricare o salvare le autorizzazioni.", saved: "Autorizzazione salvata.",
  },
} satisfies Record<UserLanguage, Record<string,string>>;

export function PrivacyGuardianAuthorizations({ contactId, departmentId, csrfToken, language }:{
  contactId: string; departmentId: string; csrfToken: string; language: UserLanguage;
}) {
  const t = copy[language];
  const path = "/api/people-records/" + encodeURIComponent(contactId) + "/privacy-guardians";
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [candidateOffset, setCandidateOffset] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [selected, setSelected] = useState("");
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ candidateQuery: search, candidateOffset: String(candidateOffset), historyOffset: String(historyOffset) });
    setLoading(true);
    setError("");
    void fetch(path+"?"+query, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error(t.error);
      const next = await response.json() as Result;
      if (!controller.signal.aborted) setResult(next);
    }).catch(() => {
      if (!controller.signal.aborted) { setResult(null); setError(t.error); }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [path, departmentId, search, candidateOffset, historyOffset, generation, t.error]);

  useEffect(() => subscribeRealtime("people-records:changed", event => {
    if (event.departmentId === departmentId && (event.payload as {contactId?:string} | undefined)?.contactId === contactId) setGeneration(value => value + 1);
  }), [contactId, departmentId]);

  function searchAccounts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchDraft.trim());
    setCandidateOffset(0);
    setSelected("");
    setVerified(false);
  }

  async function save(guardianUserId: string, expectedRevision: number, active: boolean) {
    if (busy || (active && !verified)) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(path+"/"+encodeURIComponent(guardianUserId),{
        method: "PUT", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision, active, ...(active ? { verified: true } : {}) }),
      });
      const next = await response.json() as { error?: string };
      if (!response.ok) throw new Error(next.error ?? t.error);
      setSelected("");
      setVerified(false);
      setCandidateOffset(0);
      setHistoryOffset(0);
      setSaved(true);
      setGeneration(value=>value+1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : t.error); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !result?.canAuthorize || !verified) return;
    const previous = result.authorizations.find(row => row.guardianUserId === selected);
    void save(selected,previous?.revision ?? 0,true);
  }

  return <section className="person-guardian-authorizations" aria-label={t.title}>
    <h3>{t.title}</h3><p>{t.description}</p>
    {loading && <p role="status">{t.loading}</p>}
    {error && <p role="alert">{error}</p>}
    <button className="guardian-reload" type="button" disabled={busy||loading} onClick={()=>setGeneration(value=>value+1)}>{t.reload}</button>
    {saved && <p role="status">{t.saved}</p>}
    {result && <>
      {result.authorizations.length ? <div className="guardian-authorization-list">{result.authorizations.map(row=><article key={row.guardianUserId}>
        <div><strong>{row.guardianName}</strong><span>{t[row.active?"active":"inactive"]} · {t[row.reason]} · {t.revision} {row.revision}</span><small>{t.updated} {new Date(row.updatedAt).toLocaleString(language)}</small></div>
        {row.active&&<button type="button" disabled={busy||loading} onClick={()=>void save(row.guardianUserId,row.revision,false)}>{t.revoke}</button>}
      </article>)}</div> : <p>{t.none}</p>}
      {result.canAuthorize && <>
        <form className="guardian-search" onSubmit={searchAccounts}><label>{t.search}<input type="search" maxLength={100} value={searchDraft} onChange={event=>setSearchDraft(event.target.value)} disabled={busy||loading}/></label><button type="submit" disabled={busy||loading}>{t.searchButton}</button></form>
        {result.candidates.length === 0 && <p>{t.noCandidates}</p>}
        <form onSubmit={submit}>
          <label>{t.select}<select value={selected} disabled={busy||loading||!result.candidates.length} onChange={event=>{setSelected(event.target.value);setVerified(false);}} required>
            <option value="">{t.choose}</option>{result.candidates.map(person=><option key={person.guardianUserId} value={person.guardianUserId}>{person.guardianName} ({person.username})</option>)}
          </select></label>
          <div className="guardian-pagination"><button type="button" disabled={busy||loading||candidateOffset===0} onClick={()=>{setCandidateOffset(Math.max(0,candidateOffset-result.pageSize));setSelected("");setVerified(false);}}>{t.previous}</button><button type="button" disabled={busy||loading||candidateOffset+result.pageSize>=result.candidateTotal} onClick={()=>{setCandidateOffset(candidateOffset+result.pageSize);setSelected("");setVerified(false);}}>{t.next}</button></div>
          <label className="guardian-verification"><input type="checkbox" checked={verified} disabled={busy||loading||!selected} onChange={event=>setVerified(event.target.checked)} />{t.confirm}</label>
          <button type="submit" disabled={busy||loading||!verified||!selected}>{t.grant}</button>
        </form>
      </>}
      {!result.canAuthorize && <p>{result.archived?t.archived:result.linked?t.linked:!result.validBirthDate?t.birth:t.age}</p>}
      <details className="guardian-authorization-history"><summary>{t.history} ({result.historyTotal})</summary>
        {result.history.map(row=><article key={row.id}><strong>{row.guardianName} · {t[row.reason]}</strong><span>{t.revision} {row.revision} · {new Date(row.recordedAt).toLocaleString(language)} · {t.by} {row.actorName??t.system}</span></article>)}
        <div className="guardian-pagination"><button type="button" disabled={loading||busy||historyOffset===0} onClick={()=>setHistoryOffset(Math.max(0,historyOffset-result.pageSize))}>{t.previous}</button><button type="button" disabled={loading||busy||historyOffset+result.pageSize>=result.historyTotal} onClick={()=>setHistoryOffset(historyOffset+result.pageSize)}>{t.next}</button></div>
      </details>
    </>}
  </section>;
}
