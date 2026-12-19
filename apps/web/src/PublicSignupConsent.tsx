import type { UserLanguage } from "@smart-church/contracts";
import { LegalMarkdown } from "./LegalMarkdown";
import "./privacy-settings.css";
import "./public-signup-consent.css";

export type PublicSignupConsentTerms = { required: boolean; revision: number; minimumAge: number; noticeText: string; selfText: string };
export type SignupConsentEvidence = {
  revision: number; acceptedOn: string; acceptedAt: string; kind: "self"|"guardian"|"manual";
  minimumAge: number; ageAtAcceptance: number|null; birthDate: string|null; noticeText: string; statementText: string;
  methodCode?:string;methodLabel?:string;grantor?:"self"|"guardian"|"unspecified";
};
const copy = {
  en:{title:"Privacy consent",birthday:"Date of birth",age:"Minimum age for independent consent",linked:"Your date of birth will be checked using your linked account.",agree:"I have read the privacy notice and accept the consent declaration.",accepted:"Consent given",revision:"Revision",recordedAge:"Age at consent",details:"View submitted consent",missing:"No consent evidence was submitted.",existing:"For an application matching an existing person, the submitted evidence remains with the application."},
  de:{title:"Datenschutzeinwilligung",birthday:"Geburtsdatum",age:"Mindestalter für eigene Einwilligung",linked:"Dein Geburtsdatum wird anhand deines verknüpften Kontos geprüft.",agree:"Ich habe den Datenschutzhinweis gelesen und akzeptiere die Einwilligungserklärung.",accepted:"Einwilligung erteilt",revision:"Version",recordedAge:"Alter bei Einwilligung",details:"Übermittelte Einwilligung anzeigen",missing:"Es wurde keine Einwilligung übermittelt.",existing:"Bei einer bereits vorhandenen Person bleibt die übermittelte Einwilligung bei der Anmeldung."},
  fr:{title:"Consentement relatif aux données",birthday:"Date de naissance",age:"Âge minimum pour consentir soi-même",linked:"Votre date de naissance sera vérifiée via votre compte lié.",agree:"J’ai lu l’avis de confidentialité et j’accepte la déclaration de consentement.",accepted:"Consentement donné",revision:"Version",recordedAge:"Âge lors du consentement",details:"Voir le consentement transmis",missing:"Aucun consentement n’a été transmis.",existing:"Si une personne existe déjà, le consentement transmis reste associé à la demande."},
  it:{title:"Consenso sulla protezione dei dati",birthday:"Data di nascita",age:"Età minima per il proprio consenso",linked:"La data di nascita sarà verificata tramite il tuo account collegato.",agree:"Ho letto l’informativa sulla protezione dei dati e accetto la dichiarazione di consenso.",accepted:"Consenso prestato",revision:"Versione",recordedAge:"Età al consenso",details:"Vedi il consenso inviato",missing:"Non è stato inviato alcun consenso.",existing:"Se la persona esiste già, il consenso inviato resta associato alla richiesta."},
} satisfies Record<UserLanguage,Record<string,string>>;

export function signupConsentPayload(terms: PublicSignupConsentTerms | null | undefined, values: FormData, linked=false) {
  if (!terms?.required) return {};
  return {
    consentRevision:terms.revision,consentAccepted:values.get("consentAccepted")==="yes",
    ...(!linked ? {birthDate:String(values.get("birthDate")??"")} : {}),
  };
}

export function PublicSignupConsentFields({terms,language,linked=false}:{terms:PublicSignupConsentTerms;language:UserLanguage;linked?:boolean}) {
  if (!terms.required) return null;
  const text=copy[language];
  return <fieldset className="public-signup-consent">
    <legend>{text.title}</legend>
    <div className="privacy-document" data-no-translate><LegalMarkdown text={terms.noticeText} /></div>
    <p>{text.age}: {terms.minimumAge}</p>
    {linked ? <p>{text.linked}</p> : <label>{text.birthday}<input name="birthDate" type="date" autoComplete="bday" required /></label>}
    <div className="privacy-document" data-no-translate><LegalMarkdown text={terms.selfText} /></div>
    <label><input name="consentAccepted" type="checkbox" value="yes" required /> {text.agree}</label>
  </fieldset>;
}

export function SignupConsentEvidenceDetails({evidence,language,existingMatch=false}:{evidence?:SignupConsentEvidence|null;language:UserLanguage;existingMatch?:boolean}) {
  const text=copy[language];
  if (!evidence) return <small>{text.missing}</small>;
  return <details className="public-signup-consent-evidence">
    <summary>{text.details} · {evidence.acceptedOn}</summary>
    <dl><div><dt>{text.accepted}</dt><dd>{evidence.acceptedOn}</dd></div>
      <div><dt>{text.revision}</dt><dd>{evidence.revision}</dd></div>
      {evidence.methodLabel && <div><dt>{{en:"Consent method",de:"Einwilligungsart",fr:"Mode de consentement",it:"Metodo di consenso"}[language]}</dt><dd data-no-translate>{evidence.methodLabel}</dd></div>}
      {evidence.grantor && <div><dt>{{en:"Consent given by",de:"Einwilligung durch",fr:"Consentement donné par",it:"Consenso prestato da"}[language]}</dt><dd>{{self:{en:"Self",de:"Selbst",fr:"Soi-même",it:"Persona interessata"},guardian:{en:"Guardian",de:"Sorgeberechtigte Person",fr:"Représentant légal",it:"Tutore"},unspecified:{en:"Unspecified",de:"Nicht angegeben",fr:"Non précisé",it:"Non specificato"}}[evidence.grantor][language]}</dd></div>}
      {evidence.birthDate && <div><dt>{text.birthday}</dt><dd>{evidence.birthDate}</dd></div>}
      {evidence.ageAtAcceptance!==null && <div><dt>{text.recordedAge}</dt><dd>{evidence.ageAtAcceptance}</dd></div>}
    </dl>
    <div className="privacy-document" data-no-translate><LegalMarkdown text={evidence.noticeText} /><LegalMarkdown text={evidence.statementText} /></div>
    {existingMatch && <small>{text.existing}</small>}
  </details>;
}
