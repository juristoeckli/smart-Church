import { getActiveLanguage } from "./i18n";

const labels = {
  en: {
    title: "Manage my groups", search: "Find a group", empty: "No matching groups.", loading: "Loading groups…",
    retry: "Reload", unavailable: "Could not load your groups.", failed: "The change could not be saved. Reload to check your membership.",
    stale: "The group or signup form changed. Reload and check the details before continuing.",
    joined: "Member", pending: "Awaiting approval", waitlist: "On the waiting list", full: "Full",
    immediate: "Direct signup", review: "Approval required", join: "Join group", apply: "Request to join",
    leave: "Leave group", withdraw: "Withdraw request", cancel: "Cancel", confirm: "Confirm",
    leaveHint: "Leaving may end your access to this group. Rejoining depends on available places and the current signup rules.",
    withdrawHint: "Withdrawing cancels your request. Any place in the queue will be lost.",
    sent: "Request sent.", added: "You joined the group.", left: "You left the group.", withdrawn: "Request withdrawn.",
    paused: "Paused", unlinked: "Ask an administrator to link your account to a person before joining.", back: "Previous", more: "Next", all: "All groups", mine: "My groups",
  },
  de: {
    title: "Meine Gruppen verwalten", search: "Gruppe suchen", empty: "Keine passenden Gruppen.", loading: "Gruppen werden geladen…",
    retry: "Neu laden", unavailable: "Deine Gruppen konnten nicht geladen werden.", failed: "Änderung nicht gespeichert. Lade die Seite neu, um deine Mitgliedschaft zu prüfen.",
    stale: "Gruppe oder Anmeldeformular geändert. Lade die Daten neu und prüfe sie, bevor du fortfährst.",
    joined: "Mitglied", pending: "Wartet auf Bestätigung", waitlist: "Auf der Warteliste", full: "Voll",
    immediate: "Direkte Anmeldung", review: "Bestätigung erforderlich", join: "Gruppe beitreten", apply: "Beitritt anfragen",
    leave: "Gruppe verlassen", withdraw: "Anfrage zurückziehen", cancel: "Abbrechen", confirm: "Bestätigen",
    leaveHint: "Beim Austritt verlierst du möglicherweise den Zugriff auf diese Gruppe. Ein erneuter Beitritt hängt von freien Plätzen und den aktuellen Anmelderegeln ab.",
    withdrawHint: "Du ziehst deine Anfrage zurück und verlierst einen allfälligen Platz auf der Warteliste.",
    sent: "Anfrage gesendet.", added: "Du bist der Gruppe beigetreten.", left: "Du hast die Gruppe verlassen.", withdrawn: "Anfrage zurückgezogen.",
    paused: "Pausiert", unlinked: "Bitte die Administration, dein Konto vor dem Beitritt mit einer Person zu verknüpfen.", back: "Zurück", more: "Weiter", all: "Alle Gruppen", mine: "Meine Gruppen",
  },
  fr: {
    title: "Gérer mes groupes", search: "Rechercher un groupe", empty: "Aucun groupe correspondant.", loading: "Chargement des groupes…",
    retry: "Recharger", unavailable: "Impossible de charger vos groupes.", failed: "Modification non enregistrée. Rechargez pour vérifier votre adhésion.",
    stale: "Le groupe ou le formulaire a changé. Rechargez et vérifiez les informations avant de continuer.",
    joined: "Membre", pending: "En attente d’approbation", waitlist: "Sur liste d’attente", full: "Complet",
    immediate: "Inscription directe", review: "Approbation requise", join: "Rejoindre le groupe", apply: "Demander à rejoindre",
    leave: "Quitter le groupe", withdraw: "Retirer la demande", cancel: "Annuler", confirm: "Confirmer",
    leaveHint: "Vous risquez de perdre l’accès au groupe. Une nouvelle inscription dépendra des places disponibles et des règles en vigueur.",
    withdrawHint: "Le retrait annule votre demande et vous fait perdre votre place éventuelle sur la liste d’attente.",
    sent: "Demande envoyée.", added: "Vous avez rejoint le groupe.", left: "Vous avez quitté le groupe.", withdrawn: "Demande retirée.",
    paused: "En pause", unlinked: "Demandez à l’administration de relier votre compte à une personne avant de rejoindre un groupe.", back: "Précédent", more: "Suivant", all: "Tous les groupes", mine: "Mes groupes",
  },
  it: {
    title: "Gestisci i miei gruppi", search: "Cerca un gruppo", empty: "Nessun gruppo corrispondente.", loading: "Caricamento gruppi…",
    retry: "Ricarica", unavailable: "Impossibile caricare i gruppi.", failed: "Modifica non salvata. Ricarica per verificare la tua iscrizione.",
    stale: "Il gruppo o il modulo è cambiato. Ricarica e controlla i dati prima di continuare.",
    joined: "Membro", pending: "In attesa di approvazione", waitlist: "In lista d’attesa", full: "Completo",
    immediate: "Iscrizione diretta", review: "Approvazione richiesta", join: "Iscriviti al gruppo", apply: "Richiedi iscrizione",
    leave: "Lascia il gruppo", withdraw: "Ritira richiesta", cancel: "Annulla", confirm: "Conferma",
    leaveHint: "Potresti perdere l’accesso al gruppo. Una nuova iscrizione dipenderà dai posti disponibili e dalle regole in vigore.",
    withdrawHint: "Il ritiro annulla la richiesta e comporta la perdita dell’eventuale posto in lista d’attesa.",
    sent: "Richiesta inviata.", added: "Iscrizione completata.", left: "Hai lasciato il gruppo.", withdrawn: "Richiesta ritirata.",
    paused: "In pausa", unlinked: "Chiedi all’amministrazione di collegare il tuo account a una persona prima di iscriverti.", back: "Indietro", more: "Avanti", all: "Tutti i gruppi", mine: "I miei gruppi",
  },
};

export function openGroupLabels() {
  return labels[getActiveLanguage()];
}
