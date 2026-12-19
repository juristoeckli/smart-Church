import { useEffect, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import "./directory-consent.css";

export type ConsentStatus = "granted" | "missing" | "withdrawn";
export type ConsentGrantor = "self" | "guardian" | "unspecified";

export type ConsentDirectoryFields = {
  consentStatus?: ConsentStatus;
  consentAcceptedOn?: string | null;
  consentMethodCode?: string | null;
  consentMethodLabel?: string | null;
  consentGrantor?: ConsentGrantor | null;
};

export type ConsentCriteria = {
  consentStatus: ConsentStatus | "";
  consentAcceptedFrom: string;
  consentAcceptedThrough: string;
  consentMethodCode: string;
  consentGrantor: ConsentGrantor | "";
};

export const emptyConsentCriteria: ConsentCriteria = {
  consentStatus: "", consentAcceptedFrom: "", consentAcceptedThrough: "", consentMethodCode: "", consentGrantor: "",
};

export type SavedConsentCriteria = { [K in keyof ConsentCriteria]?: ConsentCriteria[K] | null };

export function consentCriteriaFromView(view: SavedConsentCriteria): ConsentCriteria {
  return {
    consentStatus: view.consentStatus ?? "",
    consentAcceptedFrom: view.consentAcceptedFrom ?? "",
    consentAcceptedThrough: view.consentAcceptedThrough ?? "",
    consentMethodCode: view.consentMethodCode ?? "",
    consentGrantor: view.consentGrantor ?? "",
  };
}

export function appendConsentQuery(params: URLSearchParams, criteria: ConsentCriteria) {
  for (const [key, value] of Object.entries(criteria)) if (value) params.set(key, value);
}

type ConsentMethod = { code: string; label: string; active: boolean; revision: number; builtIn: boolean };
const copy = {
  en: {
    title: "Privacy consent", status: "Consent status", date: "Consent date", from: "Consent date from", through: "Consent date through",
    method: "Consent method", grantor: "Consented by", any: "All", granted: "Granted", missing: "Missing", withdrawn: "Withdrawn",
    self: "Person themselves", guardian: "Parent or guardian", unspecified: "Unspecified", archived: "Archived", historical: "Historical",
    dateHelp: "Date filters apply to the latest granted declaration.", clear: "Clear consent filters", loading: "Loading consent methods…",
    loadError: "Consent methods could not be loaded.", reload: "Reload",
    groupForm: "Group registration form", directOnline: "Direct online consent", written: "Written consent outside Smart-Church", oral: "Verbal consent at check-in",
  },
  de: {
    title: "Datenschutzeinwilligung", status: "Einwilligungsstatus", date: "Einwilligungsdatum", from: "Einwilligungsdatum von", through: "Einwilligungsdatum bis",
    method: "Art der Einwilligung", grantor: "Eingewilligt durch", any: "Alle", granted: "Erteilt", missing: "Fehlt", withdrawn: "Widerrufen",
    self: "Person selbst", guardian: "Eltern oder Sorgeberechtigte", unspecified: "Keine Angabe", archived: "Archiviert", historical: "Historisch",
    dateHelp: "Datumsfilter gelten für die letzte erteilte Einwilligung.", clear: "Einwilligungsfilter zurücksetzen", loading: "Einwilligungsarten werden geladen…",
    loadError: "Einwilligungsarten konnten nicht geladen werden.", reload: "Neu laden",
    groupForm: "Gruppenanmeldeformular", directOnline: "Direkte Online-Einwilligung", written: "Schriftliche Einwilligung ausserhalb von Smart-Church", oral: "Mündliche Einwilligung beim Check-in",
  },
  fr: {
    title: "Consentement relatif aux données", status: "Statut du consentement", date: "Date du consentement", from: "Consentement du", through: "Consentement au",
    method: "Mode de consentement", grantor: "Consentement donné par", any: "Tous", granted: "Accordé", missing: "Manquant", withdrawn: "Retiré",
    self: "Personne elle-même", guardian: "Parent ou représentant légal", unspecified: "Non précisé", archived: "Archivé", historical: "Historique",
    dateHelp: "Les dates filtrent la dernière déclaration accordée.", clear: "Effacer les filtres de consentement", loading: "Chargement des modes de consentement…",
    loadError: "Impossible de charger les modes de consentement.", reload: "Recharger",
    groupForm: "Formulaire d’inscription de groupe", directOnline: "Consentement direct en ligne", written: "Consentement écrit hors de Smart-Church", oral: "Consentement verbal lors de l’accueil",
  },
  it: {
    title: "Consenso sulla protezione dei dati", status: "Stato del consenso", date: "Data del consenso", from: "Consenso dal", through: "Consenso al",
    method: "Modalità di consenso", grantor: "Consenso dato da", any: "Tutti", granted: "Concesso", missing: "Mancante", withdrawn: "Revocato",
    self: "Persona interessata", guardian: "Genitore o tutore", unspecified: "Non specificato", archived: "Archiviato", historical: "Storico",
    dateHelp: "Le date filtrano l’ultima dichiarazione concessa.", clear: "Azzera filtri del consenso", loading: "Caricamento delle modalità di consenso…",
    loadError: "Impossibile caricare le modalità di consenso.", reload: "Ricarica",
    groupForm: "Modulo di iscrizione al gruppo", directOnline: "Consenso diretto online", written: "Consenso scritto fuori da Smart-Church", oral: "Consenso verbale al check-in",
  },
} satisfies Record<UserLanguage,Record<string,string>>;

const builtInLabels = {
  "group-form": "groupForm",
  "direct-online": "directOnline",
  written: "written",
  "oral-checkin": "oral",
} as const;

function methodName(code: string | null | undefined, label: string | null | undefined, language: UserLanguage) {
  if (!code) return copy[language].unspecified;
  const known = builtInLabels[code as keyof typeof builtInLabels];
  return known && (!label || label === copy.en[known]) ? copy[language][known] : label || code;
}

export function consentColumnOptions(language: UserLanguage) {
  const t = copy[language];
  return [
    { key: "consentStatus", label: t.status }, { key: "consentAcceptedOn", label: t.date },
    { key: "consentMethodLabel", label: t.method }, { key: "consentGrantor", label: t.grantor },
  ];
}

export function consentColumnValue(person: ConsentDirectoryFields, column: string, language: UserLanguage): string | undefined {
  const t = copy[language];
  if (column === "consentStatus") return person.consentStatus ? t[person.consentStatus] : "";
  if (column === "consentAcceptedOn") return person.consentAcceptedOn ?? "";
  if (column === "consentMethodLabel") return person.consentStatus && person.consentStatus !== "missing" ? methodName(person.consentMethodCode, person.consentMethodLabel, language) : "";
  if (column === "consentGrantor") return person.consentGrantor ? t[person.consentGrantor] : "";
  return undefined;
}

export function DirectoryConsentFilters({
  departmentId, language, criteria, onChange,
}: {
  departmentId: string; language: UserLanguage; criteria: ConsentCriteria; onChange: (criteria: ConsentCriteria) => void;
}) {
  const t = copy[language];
  const [methods, setMethods] = useState<ConsentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const count = Object.values(criteria).filter(Boolean).length;
  const [open, setOpen] = useState(count > 0);

  useEffect(() => {
    if (count) setOpen(true);
  }, [count]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    setMethods([]);
    if (!departmentId) return;
    void fetch("/api/contacts/consent-methods", { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("load");
        const result = await response.json() as { methods: ConsentMethod[] };
        if (!controller.signal.aborted) setMethods(result.methods);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, loadVersion]);

  function update(change: Partial<ConsentCriteria>) {
    onChange({ ...criteria, ...change });
  }

  const unavailableMethod = criteria.consentMethodCode && criteria.consentMethodCode !== "unspecified"
    && !methods.some(method => method.code === criteria.consentMethodCode);
  return <details className="people-consent-filters" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{t.title}{count ? " (" + count + ")" : ""}</summary>
    <div className="people-consent-filter-fields">
      <label>{t.status}<select value={criteria.consentStatus} onChange={event=>update({consentStatus:event.target.value as ConsentStatus|""})}>
        <option value="">{t.any}</option><option value="granted">{t.granted}</option><option value="missing">{t.missing}</option><option value="withdrawn">{t.withdrawn}</option>
      </select></label>
      <label>{t.from}<input type="date" value={criteria.consentAcceptedFrom} max={criteria.consentAcceptedThrough||undefined} onChange={event=>update({consentAcceptedFrom:event.target.value})} /></label>
      <label>{t.through}<input type="date" value={criteria.consentAcceptedThrough} min={criteria.consentAcceptedFrom||undefined} onChange={event=>update({consentAcceptedThrough:event.target.value})} /></label>
      <label>{t.method}<select value={criteria.consentMethodCode} onChange={event=>update({consentMethodCode:event.target.value})}>
        <option value="">{t.any}</option><option value="unspecified">{t.unspecified}</option>
        {unavailableMethod&&<option value={criteria.consentMethodCode}>{criteria.consentMethodCode} ({t.historical})</option>}
        {methods.map(method=><option key={method.code} value={method.code}>{methodName(method.code,method.label,language)}{!method.active?" ("+(method.revision===0?t.historical:t.archived)+")":""}</option>)}
      </select></label>
      <label>{t.grantor}<select value={criteria.consentGrantor} onChange={event=>update({consentGrantor:event.target.value as ConsentGrantor|""})}>
        <option value="">{t.any}</option><option value="self">{t.self}</option><option value="guardian">{t.guardian}</option><option value="unspecified">{t.unspecified}</option>
      </select></label>
    </div>
    <small>{t.dateHelp}</small>
    {loading&&<small role="status">{t.loading}</small>}
    {error&&<div role="alert"><small>{t.loadError}</small><button type="button" onClick={()=>setLoadVersion(value=>value+1)}>{t.reload}</button></div>}
    {count>0&&<button type="button" onClick={()=>onChange(emptyConsentCriteria)}>{t.clear}</button>}
  </details>;
}
