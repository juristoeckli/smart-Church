import { getActiveLanguage } from "../../i18n";

const messages = {
  en: {
    conflicts: "Check conflicting person IDs in ChurchTools before refreshing again",
    mixed: "{positions} positions could not be matched across {events} events with local changes. Open each event and refresh ChurchTools staffing to check for missing roles.",
    ambiguous: "Duplicate assignment IDs", roleChanged: "Changed roles or categories", assigneeChanged: "Different assignees",
    missingRole: "Missing role details", unresolved: "Unidentified assignees", overlap: "Possible duplicate roles",
  },
  de: {
    conflicts: "Widersprüchliche Personen-IDs vor dem erneuten Aktualisieren in ChurchTools prüfen",
    mixed: "{positions} Dienste in {events} lokal bearbeiteten Veranstaltungen konnten nicht zugeordnet werden. Öffne die Veranstaltungen und aktualisiere die ChurchTools-Dienste, um fehlende Rollen zu prüfen.",
    ambiguous: "Doppelte Einteilungs-IDs", roleChanged: "Geänderte Dienste oder Kategorien", assigneeChanged: "Abweichende Personen",
    missingRole: "Fehlende Dienstdetails", unresolved: "Unbekannte Personen", overlap: "Mögliche doppelte Dienste",
  },
  fr: {
    conflicts: "Vérifier les identifiants de personne contradictoires dans ChurchTools avant de réessayer",
    mixed: "{positions} postes sans correspondance dans {events} événements modifiés localement. Ouvrez chaque événement et actualisez les services ChurchTools pour vérifier les rôles manquants.",
    ambiguous: "Identifiants d’affectation en double", roleChanged: "Rôles ou catégories modifiés", assigneeChanged: "Personnes différentes",
    missingRole: "Détails du rôle manquants", unresolved: "Personnes non identifiées", overlap: "Rôles potentiellement en double",
  },
  it: {
    conflicts: "Verifica gli identificativi discordanti delle persone in ChurchTools prima di riprovare",
    mixed: "{positions} ruoli senza corrispondenza in {events} eventi modificati localmente. Apri ciascun evento e aggiorna i servizi ChurchTools per controllare i ruoli mancanti.",
    ambiguous: "ID di assegnazione duplicati", roleChanged: "Ruoli o categorie modificati", assigneeChanged: "Persone diverse",
    missingRole: "Dettagli del ruolo mancanti", unresolved: "Persone non identificate", overlap: "Possibili ruoli duplicati",
  },
};

export function mixedRosterNotice(positions: number, events: number) {
  return messages[getActiveLanguage()].mixed.replace("{positions}", String(positions)).replace("{events}", String(events));
}

export function staffingReviewReasons(counts?: Record<string, number>) {
  const { mixed: _mixed, ...labels } = messages[getActiveLanguage()];
  return Object.entries(labels).flatMap(([key, label]) => {
    const count = counts?.[key];
    return count && Number.isInteger(count) && count > 0 ? [label + " (" + count + ")"] : [];
  });
}
