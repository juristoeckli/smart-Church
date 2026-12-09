import type { UserLanguage } from "@smart-church/contracts";

export const privateCalendarBookingPurpose = "Calendar booking";

export const calendarBookingPrivacy: Record<UserLanguage, string> = {
  en: "The shared resource booking uses “Calendar booking” as its purpose. Your appointment title stays private.",
  de: "Bei der gemeinsamen Ressourcenbuchung steht «Calendar booking» als Zweck. Der Titel deines Termins bleibt privat.",
  fr: "La réservation de ressource partagée utilise « Calendar booking » comme motif. Le titre de votre rendez-vous reste privé.",
  it: "La prenotazione della risorsa condivisa usa «Calendar booking» come motivo. Il titolo dell’appuntamento rimane privato.",
};
