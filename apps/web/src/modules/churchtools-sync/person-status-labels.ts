import { getActiveLanguage } from "../../i18n";

export type StatusTarget = "member" | "visitor" | "skip";
export type PersonStatuses = {
  definitions: {sourceId: string; name: string; isMember: boolean; target: StatusTarget; count: number}[];
  unmapped: number;
};

const labels = {
  en: {
    migrationOnly: "Save for one-time migration only",
    pausedHelp: "Leave sync paused so you can review people and statuses before importing. Enabling sync later can add people skipped by the migration.",
    pausedSaved: "Connection verified. Sync is paused. You can preview the migration now.",
    option: "Map statuses for new people",
    help: "By default new people become members. Preview to choose how to map each ChurchTools status. When enabled, new people are skipped if the status is unknown, they are archived or deceased, or either flag is missing. Existing contacts retain their status in both migration and scheduled sync.",
    title: "New people by source status", unmapped: "Without a usable status",
    member: "Member", visitor: "Visitor", skip: "Skip",
    refresh: "Preview again to apply your choices before importing.",
    resume: "The saved preview includes status mappings. Enable this option to continue with the saved choices or create a new preview.",
    reset: "Reset to ChurchTools defaults", missing: "Preview did not return status mappings.",
  },
  de: {
    migrationOnly: "Nur für die einmalige Migration speichern",
    pausedHelp: "Die Synchronisierung bleibt pausiert. So kannst du Personen und Status vor dem Import prüfen. Bei einer späteren Synchronisierung können übersprungene Personen hinzugefügt werden.",
    pausedSaved: "Verbindung geprüft. Die Synchronisierung ist pausiert. Die Migrationsvorschau ist jetzt verfügbar.",
    option: "Status für neue Personen zuordnen",
    help: "Neue Personen werden standardmässig Mitglieder. In der Vorschau kannst du jeden ChurchTools-Status zuordnen. Bei aktiver Zuordnung werden neue Personen bei unbekanntem Status, Archivierung, Tod oder fehlenden Angaben zu Archivierung oder Tod übersprungen. Bestehende Kontakte behalten ihren Status bei Migration und geplanter Synchronisierung.",
    title: "Neue Personen nach Quellstatus", unmapped: "Ohne verwendbaren Status",
    member: "Mitglied", visitor: "Besucher", skip: "Überspringen",
    refresh: "Erstelle vor dem Import eine neue Vorschau, um die Auswahl zu übernehmen.",
    resume: "Die gespeicherte Vorschau enthält Statuszuordnungen. Aktiviere diese Option zum Fortsetzen oder erstelle eine neue Vorschau.",
    reset: "ChurchTools-Standardwerte wiederherstellen", missing: "Die Vorschau enthält keine Statuszuordnungen.",
  },
  fr: {
    migrationOnly: "Enregistrer uniquement pour la migration ponctuelle",
    pausedHelp: "La synchronisation reste en pause pour vérifier les personnes et les statuts avant l’importation. Une synchronisation ultérieure peut ajouter des personnes ignorées.",
    pausedSaved: "Connexion vérifiée. La synchronisation est en pause. Vous pouvez prévisualiser la migration.",
    option: "Associer les statuts des nouvelles personnes",
    help: "Par défaut, les nouvelles personnes deviennent membres. Lancez un aperçu pour associer chaque statut ChurchTools. Cette option ignore les nouvelles personnes dont le statut est inconnu, qui sont archivées ou décédées ou dont ces informations manquent. Les contacts existants conservent leur statut lors de la migration et de la synchronisation planifiée.",
    title: "Nouvelles personnes par statut source", unmapped: "Sans statut utilisable",
    member: "Membre", visitor: "Visiteur", skip: "Ignorer",
    refresh: "Relancez l’aperçu pour appliquer vos choix avant l’importation.",
    resume: "L’aperçu enregistré contient des correspondances de statuts. Activez cette option pour continuer ou créez un nouvel aperçu.",
    reset: "Rétablir les valeurs par défaut de ChurchTools", missing: "Aucune correspondance de statut dans l’aperçu.",
  },
  it: {
    migrationOnly: "Salva solo per la migrazione una tantum",
    pausedHelp: "La sincronizzazione rimane in pausa per consentire la verifica di persone e stati prima dell’importazione. Attivandola in seguito si possono aggiungere persone ignorate.",
    pausedSaved: "Connessione verificata. La sincronizzazione è in pausa. Puoi visualizzare l’anteprima della migrazione.",
    option: "Associa gli stati delle nuove persone",
    help: "Per impostazione predefinita le nuove persone diventano membri. Avvia l’anteprima per associare ogni stato ChurchTools. Questa opzione ignora le nuove persone con stato sconosciuto, archiviate o decedute o per cui mancano queste informazioni. I contatti esistenti conservano lo stato durante la migrazione e la sincronizzazione pianificata.",
    title: "Nuove persone per stato di origine", unmapped: "Senza stato utilizzabile",
    member: "Membro", visitor: "Visitatore", skip: "Ignora",
    refresh: "Ripeti l’anteprima per applicare le scelte prima dell’importazione.",
    resume: "L’anteprima salvata contiene associazioni di stato. Attiva questa opzione per continuare o crea una nuova anteprima.",
    reset: "Ripristina i valori predefiniti di ChurchTools", missing: "L’anteprima non contiene associazioni di stato.",
  },
};

export function personStatusLabels() {
  return labels[getActiveLanguage()];
}
