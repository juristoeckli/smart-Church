import { getActiveLanguage } from "../../i18n";

const labels = {
  en: {
    option: "Import postal addresses and exact map pins from ChurchTools",
    help: "Only people with no address and no pin are eligible. Approximate pins are ignored. Selecting this option again can restore locations you cleared.",
    summary: "Source data before matching",
    addresses: "addresses",
    pins: "exact pins",
    invalid: "invalid locations",
    address: "Postal address",
    pin: "Exact pin",
    warning: "Invalid location data",
    resume: "The saved preview includes locations. Select this option to continue, or create a new preview without locations.",
    refresh: "Create a new preview to apply the changed location choice.",
  },
  de: {
    option: "Postadressen und genaue Kartenpunkte aus ChurchTools importieren",
    help: "Nur Personen ohne Adresse und ohne Kartenpunkt werden berücksichtigt. Ungefähre Punkte werden ignoriert. Bei erneuter Auswahl können gelöschte Ortsdaten wiederhergestellt werden.",
    summary: "Quelldaten vor dem Abgleich",
    addresses: "Adressen",
    pins: "genaue Kartenpunkte",
    invalid: "ungültige Ortsangaben",
    address: "Postadresse",
    pin: "Genauer Kartenpunkt",
    warning: "Ungültige Ortsdaten",
    resume: "Die gespeicherte Vorschau enthält Ortsdaten. Wähle diese Option zum Fortfahren oder erstelle eine neue Vorschau ohne Ortsdaten.",
    refresh: "Erstelle eine neue Vorschau, um die geänderte Auswahl für Ortsdaten zu übernehmen.",
  },
  fr: {
    option: "Importer les adresses postales et les positions exactes depuis ChurchTools",
    help: "Seules les personnes sans adresse ni position sont concernées. Les positions approximatives sont ignorées. Réactiver cette option peut rétablir des données de localisation effacées.",
    summary: "Données sources avant rapprochement",
    addresses: "adresses",
    pins: "positions exactes",
    invalid: "localisations non valides",
    address: "Adresse postale",
    pin: "Position exacte",
    warning: "Localisation non valide",
    resume: "L’aperçu enregistré inclut les localisations. Cochez cette option pour continuer ou créez un aperçu sans localisation.",
    refresh: "Générez un nouvel aperçu pour appliquer le changement de choix de localisation.",
  },
  it: {
    option: "Importa indirizzi postali e posizioni esatte da ChurchTools",
    help: "Sono incluse solo le persone senza indirizzo e senza posizione. Le posizioni approssimative vengono ignorate. Selezionando di nuovo questa opzione si possono ripristinare i dati di posizione cancellati.",
    summary: "Dati di origine prima del confronto",
    addresses: "indirizzi",
    pins: "posizioni esatte",
    invalid: "posizioni non valide",
    address: "Indirizzo postale",
    pin: "Posizione esatta",
    warning: "Posizione non valida",
    resume: "L’anteprima salvata include le posizioni. Seleziona questa opzione per continuare o crea una nuova anteprima senza posizioni.",
    refresh: "Crea una nuova anteprima per applicare la modifica relativa alle posizioni.",
  },
};

export function personLocationLabels() {
  return labels[getActiveLanguage()];
}
