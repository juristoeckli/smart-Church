import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import "./person-data-sheet.css";

type ReportValue = unknown;
type Section = { id: string; status: "available" | "restricted" | "unavailable"; rows: Record<string,ReportValue>[]; truncated: boolean; notice?: string };
type Report = { person:{name:string;contactId:string};location:string;generatedAt:string;language:string;languageFromPerson:boolean;from:string|null;through:string|null;rowLimit:number;sections:Section[] };
type Props = { contactId:string;departmentId:string;language:UserLanguage };
const languages:UserLanguage[]=["en","de","fr","it"];
const messages:Record<string,[string,string,string,string]> = {
  recordTitle:["Title","Titel","Titre","Titolo"],accountLanguage:["Account language","Kontosprache","Langue du compte","Lingua account"],
  title:["Personal data sheet","Personendatenblatt","Fiche de données personnelles","Scheda dati personali"],
  description:["Prepare and review the person's recorded information before downloading a PDF. The file is created in your browser.","Bereiten Sie die gespeicherten Personendaten auf und prüfen Sie diese vor dem PDF-Download. Die Datei wird im Browser erstellt.","Préparez et vérifiez les données de la personne avant de télécharger un PDF. Le fichier est créé dans votre navigateur.","Prepara e verifica i dati della persona prima di scaricare il PDF. Il file viene creato nel browser."],
  from:["From (optional)","Von (optional)","Du (facultatif)","Dal (facoltativo)"],through:["Through (optional)","Bis (optional)","Au (facultatif)","Al (facoltativo)"],
  rangeHelp:["Dates limit time-based records only. Profile and current memberships remain included.","Das Datum begrenzt zeitbezogene Einträge. Profil und aktuelle Mitgliedschaften bleiben enthalten.","Les dates limitent uniquement les données datées. Le profil et les affiliations actuelles restent inclus.","Le date limitano solo i dati temporali. Il profilo e le appartenenze attuali restano inclusi."],
  create:["Prepare data sheet","Datenblatt erstellen","Préparer la fiche","Prepara scheda"],loading:["Preparing…","Wird erstellt…","Préparation…","Preparazione…"],
  empty:["No recorded entries within this selection.","Keine Einträge für diese Auswahl.","Aucune donnée pour cette sélection.","Nessun dato per questa selezione."],
  available:["Available","Verfügbar","Disponible","Disponibile"],restricted:["Access restricted","Zugriff beschränkt","Accès restreint","Accesso limitato"],unavailable:["Unavailable","Nicht verfügbar","Indisponible","Non disponibile"],
  partial:["This section exceeds the report limit. Narrow the date range for dated records and review remaining records separately.","Dieser Abschnitt überschreitet das Berichtslimit. Grenzen Sie datierte Einträge zeitlich ein und prüfen Sie weitere Einträge separat.","Cette section dépasse la limite du rapport. Réduisez la période et vérifiez les autres données séparément.","Questa sezione supera il limite del rapporto. Riduci il periodo e verifica separatamente gli altri dati."],
  review:["I have reviewed the selected records and any incomplete sections for disclosure.","Ich habe die ausgewählten Angaben und unvollständigen Abschnitte zur Weitergabe geprüft.","J’ai vérifié les données sélectionnées et les sections incomplètes avant leur communication.","Ho verificato i dati selezionati e le sezioni incomplete prima della comunicazione."],
  download:["Download PDF","PDF herunterladen","Télécharger le PDF","Scarica PDF"],downloading:["Creating PDF…","PDF wird erstellt…","Création du PDF…","Creazione PDF…"],
  clear:["Clear review","Prüfung leeren","Effacer la vérification","Cancella verifica"],
  error:["Could not prepare the data sheet.","Datenblatt konnte nicht erstellt werden.","Impossible de préparer la fiche.","Impossibile preparare la scheda."],
  denied:["Server management and private People access are required.","Serververwaltung und Zugriff auf private Personendaten erforderlich.","La gestion du serveur et l’accès privé aux personnes sont requis.","Sono necessari la gestione del server e l’accesso privato alle persone."],
  pdfError:["Could not create the PDF.","PDF konnte nicht erstellt werden.","Impossible de créer le PDF.","Impossibile creare il PDF."],
  language:["Report language","Sprache des Datenblatts","Langue de la fiche","Lingua della scheda"],
  languageDefault:["The person's linked account determines the initial report language.","Das verknüpfte Benutzerkonto bestimmt die anfängliche Sprache des Datenblatts.","Le compte lié détermine la langue initiale de la fiche.","L’account collegato determina la lingua iniziale della scheda."],
  languageFallback:["No unique linked-account language is recorded. Choose the requester's language.","Keine eindeutige Sprache eines verknüpften Kontos. Wählen Sie die Sprache der anfragenden Person.","Aucune langue de compte liée n’est définie de façon unique. Choisissez la langue du demandeur.","Non è registrata una lingua univoca dell’account collegato. Scegli la lingua del richiedente."],
  overview:["Coverage and review","Umfang und Prüfung","Périmètre et vérification","Ambito e verifica"],record:["Record","Eintrag","Entrée","Voce"],records:["Entries","Einträge","Entrées","Voci"],field:["Field","Feld","Champ","Campo"],value:["Value","Wert","Valeur","Valore"],
  location:["Location","Standort","Lieu","Sede"],generatedAt:["Generated","Erstellt","Créé le","Creato il"],allDates:["All dates","Alle Daten","Toutes les dates","Tutte le date"],
  profile:["Person profile","Personenprofil","Profil de la personne","Profilo persona"],customFields:["Custom fields and tags","Benutzerfelder und Schlagwörter","Champs personnalisés et mots-clés","Campi personalizzati e tag"],
  dates:["Personal dates","Persönliche Daten","Dates personnelles","Date personali"],consents:["Consents","Einwilligungen","Consentements","Consensi"],notes:["Personal notes","Personennotizen","Notes personnelles","Note personali"],
  relationships:["Relationships","Beziehungen","Relations","Relazioni"],household:["Household membership","Haushaltszugehörigkeit","Appartenance au foyer","Appartenenza al nucleo familiare"],
  attachments:["Attachment information","Dateianhänge","Informations sur les pièces jointes","Informazioni sugli allegati"],profileHistory:["Profile change history","Profiländerungen","Historique du profil","Cronologia profilo"],
  memberships:["Group memberships","Gruppenmitgliedschaften","Affiliations aux groupes","Appartenenze ai gruppi"],managedRoles:["Managed group roles","Verwaltete Gruppenrollen","Rôles de groupe gérés","Ruoli di gruppo gestiti"],
  membershipHistory:["Group membership history","Mitgliedschaftsverlauf","Historique des affiliations","Cronologia appartenenze"],membershipFields:["Group membership fields","Mitgliedschaftsfelder","Champs d’affiliation","Campi di appartenenza"],legacyMembershipFields:["Additional membership information","Weitere Mitgliedschaftsdaten","Données d’affiliation supplémentaires","Dati di appartenenza aggiuntivi"],
  groupAttendance:["Group meeting attendance","Gruppentreffen – Teilnahme","Participation aux réunions","Presenza agli incontri"],eventAttendance:["Event attendance","Veranstaltungsteilnahme","Participation aux événements","Presenze agli eventi"],
  staffing:["Service staffing","Dienstbesetzung","Affectations aux services","Assegnazioni servizi"],staffingHistory:["Staffing history","Dienstverlauf","Historique des affectations","Cronologia assegnazioni"],
  volunteerAbsences:["Volunteer availability","Mitarbeiterverfügbarkeit","Disponibilité des bénévoles","Disponibilità volontari"],personalAbsences:["Personal absences","Persönliche Abwesenheiten","Absences personnelles","Assenze personali"],
  resourceBookings:["Resource bookings","Ressourcenbuchungen","Réservations de ressources","Prenotazioni risorse"],accounts:["Linked accounts","Verknüpfte Konten","Comptes liés","Account collegati"],
  eventRegistrations:["Public event registration records","Öffentliche Veranstaltungsanmeldungen","Inscriptions publiques aux événements","Registrazioni pubbliche eventi"],
  finance:["Finance records","Finanzdaten","Données financières","Dati finanziari"],importedProfiles:["Raw external source records","Externe Rohdaten","Données sources externes brutes","Dati esterni grezzi"],confidentialityAcceptance:["Confidentiality acceptance","Vertraulichkeitsbestätigung","Acceptation de confidentialité","Accettazione riservatezza"],privacyAcceptance:["Data-storage consent declarations","Einwilligungen zur Datenspeicherung","Déclarations de consentement au stockage des données","Dichiarazioni di consenso alla conservazione dei dati"],
  managerFieldsHidden:["Manager-only fields are excluded by your People permissions.","Verwalterfelder sind aufgrund Ihrer Personenrechte ausgeschlossen.","Les champs réservés aux gestionnaires sont exclus selon vos droits.","I campi riservati ai gestori sono esclusi in base ai tuoi permessi."],
  managerNotesHidden:["Manager-only notes are excluded by your permissions.","Verwalternotizen sind aufgrund Ihrer Rechte ausgeschlossen.","Les notes réservées aux gestionnaires sont exclues par vos droits.","Le note riservate ai gestori sono escluse in base ai tuoi permessi."],
  reviewText:["Review free text for information about third parties before disclosure.","Prüfen Sie Freitext vor Weitergabe auf Angaben zu Dritten.","Vérifiez si les textes libres contiennent des informations sur des tiers.","Verifica nei testi liberi eventuali informazioni su terzi prima della comunicazione."],
  counterpartsHidden:["Only relationship or membership facts are included; counterpart identities are withheld.","Nur Beziehungs- oder Mitgliedschaftsdaten enthalten; Angaben zu weiteren Personen bleiben ausgeblendet.","Seuls les faits de relation ou d’affiliation sont inclus; l’identité des tiers reste masquée.","Sono inclusi solo i fatti di relazione o appartenenza; le identità di terzi sono omesse."],
  attachmentMetadata:["Attachment names, sizes and dates are included. Review document contents separately.","Dateinamen, Größen und Daten sind enthalten. Prüfen Sie Dateiinhalte separat.","Les noms, tailles et dates sont inclus. Vérifiez séparément le contenu des documents.","Sono inclusi nomi, dimensioni e date. Verifica separatamente il contenuto dei documenti."],
  historyMetadata:["Change dates and actions are included. Review historical values separately.","Änderungsdaten und Aktionen sind enthalten. Prüfen Sie historische Werte separat.","Les dates et actions sont incluses. Vérifiez séparément les valeurs historiques.","Sono inclusi date e azioni. Verifica separatamente i valori storici."],
  visibleGroupsOnly:["Only groups whose membership information you can access are included.","Nur Gruppen mit zugänglichen Mitgliedschaftsdaten sind enthalten.","Seuls les groupes dont vous pouvez consulter les affiliations sont inclus.","Sono inclusi solo i gruppi con dati di appartenenza accessibili."],
  absenceNotesHidden:["Private absence notes are withheld from manager reports.","Private Abwesenheitsnotizen sind in Verwalterberichten ausgeblendet.","Les notes privées d’absence sont masquées dans les rapports de gestion.","Le note private sulle assenze sono omesse dai rapporti dei gestori."],
  linkedOnly:["Only bookings made by a linked account are included.","Nur Buchungen verknüpfter Konten sind enthalten.","Seules les réservations de comptes liés sont incluses.","Sono incluse solo le prenotazioni di account collegati."],
  accountsSafe:["Account profile and local permissions are included; authentication secrets are excluded.","Kontoprofil und Standortberechtigungen sind enthalten; Zugangsdaten bleiben ausgeschlossen.","Le profil du compte et les droits locaux sont inclus; les secrets d’authentification restent exclus.","Profilo e permessi locali inclusi; i segreti di autenticazione sono esclusi."],
  identityReview:["This source requires a separate identity and permission review. No uncertain matching is performed.","Diese Quelle erfordert eine separate Identitäts- und Berechtigungsprüfung. Es erfolgt kein unsicherer Abgleich.","Cette source nécessite une vérification distincte de l’identité et des droits. Aucun rapprochement incertain n’est effectué.","Questa fonte richiede una verifica separata dell’identità e dei permessi. Non vengono effettuati abbinamenti incerti."],
  notRecorded:["No account privacy acceptance record is available in this report.","Für diesen Bericht steht keine Datenschutzbestätigung des Kontos zur Verfügung.","Aucune acceptation de confidentialité du compte n’est disponible dans ce rapport.","Nessuna accettazione privacy dell’account è disponibile in questo rapporto."],
  firstName:["First name","Vorname","Prénom","Nome"],lastName:["Last name","Nachname","Nom","Cognome"],email:["Email","E-Mail","E-mail","E-mail"],phone:["Phone","Telefon","Téléphone","Telefono"],
  status:["Status","Status","Statut","Stato"],street:["Street","Straße","Rue","Via"],additionalLine:["Address line","Adresszusatz","Complément d’adresse","Indirizzo aggiuntivo"],city:["City","Ort","Ville","Città"],region:["Region","Region","Région","Regione"],postalCode:["Postal code","Postleitzahl","Code postal","CAP"],mapLatitude:["Latitude","Breitengrad","Latitude","Latitudine"],mapLongitude:["Longitude","Längengrad","Longitude","Longitudine"],country:["Country","Land","Pays","Paese"],
  createdAt:["Created","Erstellt","Créé le","Creato il"],updatedAt:["Updated","Aktualisiert","Mis à jour","Aggiornato"],archivedAt:["Archived","Archiviert","Archivé","Archiviato"],sourceSystem:["Source system","Quellsystem","Système source","Sistema sorgente"],label:["Label","Bezeichnung","Libellé","Etichetta"],type:["Type","Typ","Type","Tipo"],active:["Active","Aktiv","Actif","Attivo"],date:["Date","Datum","Date","Data"],
  purpose:["Purpose","Zweck","Objet","Scopo"],capturedAt:["Captured","Erfasst","Enregistré le","Registrato il"],expiresAt:["Expires","Ablauf","Expire le","Scadenza"],note:["Note","Notiz","Note","Nota"],visibility:["Visibility","Sichtbarkeit","Visibilité","Visibilità"],editedAt:["Edited","Bearbeitet","Modifié le","Modificato il"],relationship:["Relationship","Beziehung","Relation","Relazione"],linked:["Linked","Verknüpft","Lié","Collegato"],fileName:["File name","Dateiname","Nom du fichier","Nome file"],bytes:["Bytes","Bytes","Octets","Byte"],portrait:["Portrait","Porträt","Portrait","Ritratto"],action:["Action","Aktion","Action","Azione"],subject:["Subject","Thema","Sujet","Oggetto"],
  group:["Group","Gruppe","Groupe","Gruppo"],role:["Role","Rolle","Rôle","Ruolo"],joinedOn:["Joined","Eintritt","Adhésion","Ingresso"],kind:["Kind","Art","Type","Tipo"],previousRole:["Previous role","Vorherige Rolle","Rôle précédent","Ruolo precedente"],previousStatus:["Previous status","Vorheriger Status","Statut précédent","Stato precedente"],checkedInAt:["Check-in time","Check-in-Zeit","Heure d’arrivée","Ora check-in"],firstTimeVisitor:["First-time visitor","Erstbesucher","Première visite","Prima visita"],followUpStatus:["Follow-up status","Nachverfolgungsstatus","Statut de suivi","Stato follow-up"],
  category:["Category","Kategorie","Catégorie","Categoria"],cancelledAt:["Cancelled","Abgesagt","Annulé","Annullato"],origin:["Origin","Herkunft","Origine","Origine"],startsOn:["Starts on","Beginn","Début","Inizia il"],endsOn:["Ends on","Ende","Fin","Termina il"],reason:["Reason","Grund","Motif","Motivo"],resource:["Resource","Ressource","Ressource","Risorsa"],startsAt:["Starts at","Beginn","Début","Inizio"],endsAt:["Ends at","Ende","Fin","Fine"],username:["Username","Benutzername","Nom d’utilisateur","Nome utente"],displayName:["Display name","Anzeigename","Nom affiché","Nome visualizzato"],enabled:["Enabled","Aktiviert","Activé","Abilitato"],locationRole:["Location role","Standortrolle","Rôle local","Ruolo locale"],permissions:["Permissions","Berechtigungen","Droits","Permessi"],modulePermissions:["Module permissions","Modulberechtigungen","Droits des modules","Permessi moduli"],serverPermissions:["Server permissions","Serverberechtigungen","Droits du serveur","Permessi server"],methodCode:["Consent method code","Code der Einwilligungsart","Code du mode de consentement","Codice modalità consenso"],methodLabel:["Consent method","Einwilligungsart","Mode de consentement","Modalità consenso"],grantor:["Grantor","Einwilligende Person","Personne ayant consenti","Chi ha dato il consenso"],self:["Person themselves","Person selbst","La personne elle-même","La persona stessa"],guardian:["Parent or legal guardian","Eltern oder gesetzliche Vertretung","Parent ou représentant légal","Genitore o rappresentante legale"],unspecified:["Not recorded","Nicht erfasst","Non enregistré","Non registrato"],acceptedRevision:["Accepted revision","Bestätigte Revision","Version acceptée","Revisione accettata"],acceptedAt:["Accepted at","Bestätigt am","Accepté le","Accettato il"],recordedAt:["Recorded at","Erfasst am","Enregistré le","Registrato il"],minimumAge:["Minimum age","Mindestalter","Âge minimum","Età minima"],ageAtAcceptance:["Age at declaration","Alter bei Erklärung","Âge à la déclaration","Età alla dichiarazione"],birthDate:["Birth date","Geburtsdatum","Date de naissance","Data di nascita"],noticeText:["Data-storage notice","Hinweis zur Datenspeicherung","Information sur le stockage","Informativa conservazione dati"],statementText:["Declaration wording","Wortlaut der Erklärung","Texte de déclaration","Testo della dichiarazione"],currentRevision:["Current revision","Aktuelle Revision","Version actuelle","Revisione attuale"],currentEnabled:["Current declaration enabled","Aktuelle Erklärung aktiviert","Déclaration actuelle activée","Dichiarazione attuale abilitata"],currentAccepted:["Current declaration accepted","Aktuelle Erklärung bestätigt","Déclaration actuelle acceptée","Dichiarazione attuale accettata"],source:["Source","Quelle","Source","Fonte"],
  yes:["Yes","Ja","Oui","Sì"],no:["No","Nein","Non","No"],member:["Member","Mitglied","Membre","Membro"],visitor:["Visitor","Besucher","Visiteur","Visitatore"],pending:["Pending","Offen","En attente","In sospeso"],granted:["Granted","Erteilt","Accordé","Concesso"],withdrawn:["Withdrawn","Widerrufen","Retiré","Revocato"],accepted:["Accepted","Zugesagt","Accepté","Accettato"],declined:["Declined","Abgelehnt","Refusé","Rifiutato"],present:["Present","Anwesend","Présent","Presente"],absent:["Absent","Abwesend","Absent","Assente"],excused:["Excused","Entschuldigt","Excusé","Giustificato"],cancelled:["Cancelled","Abgesagt","Annulé","Annullato"],private_people:["Private People","Private Personen","Personnes privées","Persone private"],people_managers:["People managers","Personenverwaltung","Gestionnaires des personnes","Gestori persone"],
};
const translate=(language:UserLanguage,key:string)=>messages[key]?.[languages.indexOf(language)]??key;
const isLanguage=(value:string):value is UserLanguage=>languages.some(language=>language===value);
const humanize=(value:string)=>value.replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,char=>char.toUpperCase());
function label(language:UserLanguage,key:string){
  const field=key==="title"?"recordTitle":key==="language"?"accountLanguage":key;
  return messages[field]?translate(language,field):humanize(field);
}
function formatValue(value:ReportValue,language:UserLanguage,key?:string):string {
  if(value===null||value===undefined||value==="")return "—";
  if(typeof value==="boolean")return translate(language,value?"yes":"no");
  if(typeof value==="number")return new Intl.NumberFormat(language).format(value);
  if(Array.isArray(value))return value.map(item=>formatValue(item,language,key)).join(", ");
  if(typeof value==="object")return Object.entries(value).map(([key,item])=>`${label(language,key)}: ${formatValue(item,language,key)}`).join("\n");
  if(typeof value==="string"){
    if(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/.test(value)&&!Number.isNaN(Date.parse(value))){
      return new Intl.DateTimeFormat(language,{dateStyle:"medium",...(value.includes("T")?{timeStyle:"short",timeZone:"UTC"}:{timeZone:"UTC"})}).format(new Date(value));
    }
    if(key&&["status","visibility","role","reason","kind","type","origin","action","followUpStatus","grantor"].includes(key)&&messages[value])return translate(language,value);
    return value;
  }
  return String(value);
}
async function downloadReport(report:Report,language:UserLanguage){
  const {downloadServiceTablePdf}=await import("../../service-table-pdf");
  const t=(key:string)=>translate(language,key);
  const rows:({section:string}|{cells:string[]})[]=[];
  for(const section of report.sections){
    rows.push({section:t(section.id)},{cells:[t(section.status),`${section.rows.length} ${t("records")}`]});
    if(section.notice)rows.push({cells:[t("overview"),t(section.notice)]});
    if(section.truncated)rows.push({cells:[t("overview"),t("partial")]});
    if(section.status==="available"&&!section.rows.length)rows.push({cells:["",t("empty")]});
    section.rows.forEach((row,index)=>{
      if(section.rows.length>1)rows.push({cells:[t("record"),String(index+1)]});
      for(const [key,value] of Object.entries(row))rows.push({cells:[label(language,key),formatValue(value,language,key)]});
    });
  }
  await downloadServiceTablePdf({title:`${t("title")} – ${report.person.name}`,
    context:[`${t("location")}: ${report.location}`,`${t("generatedAt")}: ${formatValue(report.generatedAt,language)}`,
      report.from||report.through?`${t("from")}: ${formatValue(report.from,language)} – ${t("through")}: ${formatValue(report.through,language)}`:t("allDates")],
    notice:t("reviewText"),headings:[t("field"),t("value")],widths:["30%","70%"],rows},`${t("title")}-${report.person.name}`);
}

export function PersonDataSheet({contactId,departmentId,language}:Props){
  const [from,setFrom]=useState(""),[through,setThrough]=useState("");
  const [report,setReport]=useState<Report|null>(null),[reportLanguage,setReportLanguage]=useState<UserLanguage>(language);
  const [busy,setBusy]=useState(false),[downloading,setDownloading]=useState(false),[reviewed,setReviewed]=useState(false),[error,setError]=useState("");
  const requestRef=useRef<AbortController|null>(null);
  const selectedScope=useRef("");
  const scope=departmentId+"/"+contactId;
  const t=(key:string)=>translate(language,key);
  useEffect(()=>{
    selectedScope.current=scope;
    requestRef.current?.abort();setReport(null);setError("");setReviewed(false);setBusy(false);setDownloading(false);setFrom("");setThrough("");
    return()=>requestRef.current?.abort();
  },[scope]);
  function clear(){requestRef.current?.abort();setReport(null);setReviewed(false);setError("");setBusy(false);}
  async function prepare(event:FormEvent){
    event.preventDefault();clear();setBusy(true);
    const controller=new AbortController();requestRef.current=controller;
    const params=new URLSearchParams();if(from)params.set("from",from);if(through)params.set("through",through);
    try{
      const response=await fetch(`/api/people-records/${encodeURIComponent(contactId)}/data-sheet?${params}`,{headers:{"x-department-id":departmentId},cache:"no-store",signal:controller.signal});
      if(response.status===403)throw new Error("denied");
      if(!response.ok)throw new Error("error");
      const result:Report=await response.json();
      if(!controller.signal.aborted&&selectedScope.current===scope){
        setReport(result);setReportLanguage(isLanguage(result.language)?result.language:language);setReviewed(false);
      }
    }catch(error){if(!controller.signal.aborted)setError(error instanceof Error&&error.message==="denied"?"denied":"error");}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  async function download(){
    if(!report||!reviewed)return;
    setDownloading(true);setError("");
    try{await downloadReport(report,reportLanguage);}catch{if(selectedScope.current===scope)setError("pdfError");}
    finally{if(selectedScope.current===scope)setDownloading(false);}
  }
  return <section className="person-data-sheet">
    <h3>{t("title")}</h3><p>{t("description")}</p>
    <form onSubmit={prepare}>
      <div className="field-grid"><label>{t("from")}<input type="date" value={from} max={through||undefined} onChange={event=>{clear();setFrom(event.target.value);}} /></label>
      <label>{t("through")}<input type="date" value={through} min={from||undefined} onChange={event=>{clear();setThrough(event.target.value);}} /></label></div>
      <p>{t("rangeHelp")}</p>
      <button type="submit" disabled={busy||Boolean(from&&through&&from>through)}>{busy?t("loading"):t("create")}</button>
    </form>
    {error&&<p role="alert">{t(error)}</p>}
    {report&&<div>
      <h4>{report.person.name} – {t("overview")}</h4><p>{report.location} · {formatValue(report.generatedAt,language)}</p>
      <label>{t("language")}<select value={reportLanguage} onChange={event=>setReportLanguage(event.target.value as UserLanguage)}>
        <option value="en">English</option><option value="de">Deutsch</option><option value="fr">Français</option><option value="it">Italiano</option>
      </select></label><p>{t(report.languageFromPerson?"languageDefault":"languageFallback")}</p>
      {report.sections.map(section=><details key={section.id}>
        <summary>{t(section.id)} · {t(section.status)}{section.status==="available"?` · ${section.rows.length} ${t("records")}`:""}{section.truncated?` · ${t("partial")}`:""}</summary>
        {section.notice&&<p>{t(section.notice)}</p>}
        {section.truncated&&<p role="status">{t("partial")}</p>}
        {section.status==="available"&&!section.rows.length&&<p>{t("empty")}</p>}
        {section.rows.map((row,index)=><dl key={index}>{Object.entries(row).map(([key,value])=><div key={key}>
          <dt>{label(language,key)}</dt><dd style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{formatValue(value,language,key)}</dd>
        </div>)}</dl>)}
      </details>)}
      <p>{t("reviewText")}</p><label><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)} /> {t("review")}</label>
      <div><button type="button" disabled={!reviewed||downloading} onClick={()=>void download()}>{downloading?t("downloading"):t("download")}</button>
      <button type="button" onClick={clear}>{t("clear")}</button></div>
    </div>}
  </section>;
}
