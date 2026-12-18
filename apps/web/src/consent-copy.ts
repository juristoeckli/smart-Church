import type { UserLanguage } from "@smart-church/contracts";

const labels = {
  en: {
    title: "Privacy consent", description: "Configure how people acknowledge the privacy notice and how consent is recorded for new or existing people.",
    age: "Minimum age for own consent", ageHelp: "People younger than this age require consent from a verified parent or guardian.",
    manual: "Require consent when creating people manually", api: "Require consent when creating people through the API", public: "Require consent on public registration forms", prompt: "Ask existing members for missing consent",
    notice: "Privacy notice (Markdown)", self: "Own consent statement (Markdown)", guardian: "Parent or guardian statement (Markdown)",
    preview: "Preview", reload: "Reload", saved: "Saved", save: "Save", saving: "Saving…", loading: "Loading…", revision: "Revision", updated: "Last updated",
    error: "Could not load privacy consent settings.", saveError: "Could not save privacy consent settings.",
    bannerTitle: "Privacy consent requested", bannerHelp: "Review the notice and the declaration for each person below. You can continue using the workspace and respond later.",
    own: "Your own consent", child: "Consent as parent or guardian", agree: "I have read the notice and accept the declaration.",
    guardianAgree: "I confirm that I am authorized to consent for this child and accept the declaration.", accept: "Record consent", accepting: "Recording…",
    later: "Later", reopen: "Review privacy consent", recorded: "Consent recorded.", promptError: "Could not load privacy consent requests.", acceptError: "Consent could not be recorded. Reload and review the current request.",
  },
  de: {
    title: "Datenschutzeinwilligung", description: "Lege fest, wie Personen die Datenschutzhinweise zur Kenntnis nehmen und Einwilligungen für neue oder bestehende Personen erfasst werden.",
    age: "Mindestalter für eigene Einwilligung", ageHelp: "Jüngere Personen benötigen die Einwilligung eines nachgewiesenen Elternteils oder einer sorgeberechtigten Person.",
    manual: "Einwilligung bei manueller Personenerfassung verlangen", api: "Einwilligung bei Personenerfassung über die API verlangen", public: "Einwilligung auf öffentlichen Anmeldeformularen verlangen", prompt: "Bestehende Mitglieder um fehlende Einwilligung bitten",
    notice: "Datenschutzhinweis (Markdown)", self: "Eigene Einwilligungserklärung (Markdown)", guardian: "Erklärung für Eltern oder Sorgeberechtigte (Markdown)",
    preview: "Vorschau", reload: "Neu laden", saved: "Gespeichert", save: "Speichern", saving: "Wird gespeichert…", loading: "Wird geladen…", revision: "Version", updated: "Letzte Änderung",
    error: "Einwilligungseinstellungen konnten nicht geladen werden.", saveError: "Einwilligungseinstellungen konnten nicht gespeichert werden.",
    bannerTitle: "Datenschutzeinwilligung angefragt", bannerHelp: "Prüfe die Hinweise und die Erklärung für jede unten aufgeführte Person. Du kannst den Arbeitsbereich weiter nutzen und später antworten.",
    own: "Deine eigene Einwilligung", child: "Einwilligung als Elternteil oder Sorgeberechtigte/r", agree: "Ich habe den Hinweis gelesen und akzeptiere die Erklärung.",
    guardianAgree: "Ich bestätige, dass ich für dieses Kind einwilligen darf, und akzeptiere die Erklärung.", accept: "Einwilligung erfassen", accepting: "Wird erfasst…",
    later: "Später", reopen: "Datenschutzeinwilligung prüfen", recorded: "Einwilligung erfasst.", promptError: "Einwilligungsanfragen konnten nicht geladen werden.", acceptError: "Einwilligung konnte nicht erfasst werden. Lade die aktuelle Anfrage neu und prüfe sie.",
  },
  fr: {
    title: "Consentement relatif aux données", description: "Configurez la prise de connaissance de l’avis de confidentialité et l’enregistrement des consentements des personnes nouvelles ou existantes.",
    age: "Âge minimum pour consentir soi-même", ageHelp: "Les personnes plus jeunes nécessitent le consentement d’un parent ou représentant légal vérifié.",
    manual: "Exiger le consentement lors de la création manuelle d’une personne", api: "Exiger le consentement lors de la création par API", public: "Exiger le consentement sur les formulaires publics", prompt: "Demander le consentement manquant aux membres existants",
    notice: "Avis de confidentialité (Markdown)", self: "Déclaration de consentement personnel (Markdown)", guardian: "Déclaration du parent ou représentant légal (Markdown)",
    preview: "Aperçu", reload: "Recharger", saved: "Enregistré", save: "Enregistrer", saving: "Enregistrement…", loading: "Chargement…", revision: "Version", updated: "Dernière modification",
    error: "Impossible de charger les paramètres de consentement.", saveError: "Impossible d’enregistrer les paramètres de consentement.",
    bannerTitle: "Consentement demandé", bannerHelp: "Lisez l’avis et la déclaration de chaque personne ci-dessous. Vous pouvez continuer à utiliser l’espace de travail et répondre plus tard.",
    own: "Votre consentement personnel", child: "Consentement du parent ou représentant légal", agree: "J’ai lu l’avis et j’accepte la déclaration.",
    guardianAgree: "Je confirme être habilité à consentir pour cet enfant et j’accepte la déclaration.", accept: "Enregistrer le consentement", accepting: "Enregistrement…",
    later: "Plus tard", reopen: "Consulter la demande de consentement", recorded: "Consentement enregistré.", promptError: "Impossible de charger les demandes de consentement.", acceptError: "Impossible d’enregistrer le consentement. Rechargez et vérifiez la demande actuelle.",
  },
  it: {
    title: "Consenso sulla protezione dei dati", description: "Configura come le persone prendono visione dell’informativa e come viene registrato il consenso delle persone nuove o esistenti.",
    age: "Età minima per il proprio consenso", ageHelp: "Le persone più giovani richiedono il consenso di un genitore o tutore verificato.",
    manual: "Richiedi il consenso per l’inserimento manuale di persone", api: "Richiedi il consenso per l’inserimento tramite API", public: "Richiedi il consenso nei moduli pubblici", prompt: "Richiedi ai membri esistenti il consenso mancante",
    notice: "Informativa sulla privacy (Markdown)", self: "Dichiarazione di consenso personale (Markdown)", guardian: "Dichiarazione del genitore o tutore (Markdown)",
    preview: "Anteprima", reload: "Ricarica", saved: "Salvato", save: "Salva", saving: "Salvataggio…", loading: "Caricamento…", revision: "Versione", updated: "Ultima modifica",
    error: "Impossibile caricare le impostazioni del consenso.", saveError: "Impossibile salvare le impostazioni del consenso.",
    bannerTitle: "Consenso richiesto", bannerHelp: "Leggi l’informativa e la dichiarazione per ciascuna persona elencata. Puoi continuare a utilizzare l’area di lavoro e rispondere più tardi.",
    own: "Il tuo consenso personale", child: "Consenso come genitore o tutore", agree: "Ho letto l’informativa e accetto la dichiarazione.",
    guardianAgree: "Confermo di essere autorizzato a dare il consenso per questo minore e accetto la dichiarazione.", accept: "Registra il consenso", accepting: "Registrazione…",
    later: "Più tardi", reopen: "Consulta la richiesta di consenso", recorded: "Consenso registrato.", promptError: "Impossibile caricare le richieste di consenso.", acceptError: "Impossibile registrare il consenso. Ricarica e verifica la richiesta attuale.",
  },
} satisfies Record<UserLanguage, Record<string, string>>;

export function consentText(language: UserLanguage) {
  return labels[language] ?? labels.en;
}
