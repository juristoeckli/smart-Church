import { getActiveLanguage } from "../../i18n";

export function staffingPositionCounts(source: number, saved: number) {
  return {
    en: `Positions returned by ChurchTools (${source}) · Total event positions including local roles (${saved})`,
    de: `Von ChurchTools gelieferte Positionen (${source}) · Positionen inklusive lokaler Dienste (${saved})`,
    fr: `Postes renvoyés par ChurchTools (${source}) · Total des postes, rôles locaux inclus (${saved})`,
    it: `Posizioni restituite da ChurchTools (${source}) · Totale posizioni inclusi i ruoli locali (${saved})`,
  }[getActiveLanguage()];
}

const messages = {
  en: {
    fewerSource: "Fewer positions in ChurchTools",
    capacity: "Local roster limit of 40 positions reached",
    conflicts: "Check conflicting person IDs in ChurchTools before refreshing again",
    mixed: "{positions} positions could not be matched across {events} events with local changes. These counts reflect the last full sync. Refresh individual events below to check for missing roles.",
    ambiguous: "Duplicate assignment IDs", roleChanged: "Changed roles or categories", assigneeChanged: "Different assignees",
    missingRole: "Missing role details", unresolved: "Unidentified assignees", overlap: "Possible duplicate roles",
  },
  de: {
    fewerSource: "Weniger Stellen in ChurchTools",
    capacity: "Limit von 40 lokalen Diensten erreicht",
    conflicts: "Widersprüchliche Personen-IDs vor dem erneuten Aktualisieren in ChurchTools prüfen",
    mixed: "{positions} Dienste in {events} lokal bearbeiteten Veranstaltungen konnten nicht zugeordnet werden. Die Zahlen stammen aus der letzten vollständigen Synchronisierung. Aktualisiere einzelne Veranstaltungen unten.",
    ambiguous: "Doppelte Einteilungs-IDs", roleChanged: "Geänderte Dienste oder Kategorien", assigneeChanged: "Abweichende Personen",
    missingRole: "Fehlende Dienstdetails", unresolved: "Unbekannte Personen", overlap: "Mögliche doppelte Dienste",
  },
  fr: {
    fewerSource: "Moins de postes dans ChurchTools",
    capacity: "Limite de 40 postes locaux atteinte",
    conflicts: "Vérifier les identifiants de personne contradictoires dans ChurchTools avant de réessayer",
    mixed: "{positions} postes sans correspondance dans {events} événements modifiés localement. Ces chiffres datent de la dernière synchronisation complète. Actualisez chaque événement ci-dessous.",
    ambiguous: "Identifiants d’affectation en double", roleChanged: "Rôles ou catégories modifiés", assigneeChanged: "Personnes différentes",
    missingRole: "Détails du rôle manquants", unresolved: "Personnes non identifiées", overlap: "Rôles potentiellement en double",
  },
  it: {
    fewerSource: "Meno incarichi in ChurchTools",
    capacity: "Limite di 40 ruoli locali raggiunto",
    conflicts: "Verifica gli identificativi discordanti delle persone in ChurchTools prima di riprovare",
    mixed: "{positions} ruoli senza corrispondenza in {events} eventi modificati localmente. I conteggi risalgono all’ultima sincronizzazione completa. Aggiorna i singoli eventi qui sotto.",
    ambiguous: "ID di assegnazione duplicati", roleChanged: "Ruoli o categorie modificati", assigneeChanged: "Persone diverse",
    missingRole: "Dettagli del ruolo mancanti", unresolved: "Persone non identificate", overlap: "Possibili ruoli duplicati",
  },
};

export function mixedRosterNotice(positions: number, events: number) {
  return messages[getActiveLanguage()].mixed.replace("{positions}", String(positions)).replace("{events}", String(events));
}

export function staffingReasonLabels() {
  const { mixed: _mixed, ...labels } = messages[getActiveLanguage()];
  return labels;
}

export const staffingReasonKeys = Object.keys(messages.en).filter(key => key !== "mixed") as (keyof ReturnType<typeof staffingReasonLabels>)[];

export function staffingReviewReasons(counts?: Record<string, number>) {
  return Object.entries(staffingReasonLabels()).flatMap(([key, label]) => {
    const count = counts?.[key];
    return count && Number.isInteger(count) && count > 0 ? [label + " (" + count + ")"] : [];
  });
}
