import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { getActiveLanguage } from "./i18n";
import { translateModuleMessage } from "./modules/translations";

const sections = [
  { id: "identity", title: "Public website identity", items: ["organizationName", "address", "email", "phone", "socialLinks", "serviceHours"] },
  { id: "branding", title: "Website branding", items: ["logo"] },
  { id: "settings", title: "Public website settings", items: ["homepage", "enabled"] },
] as const;
const fields = sections.flatMap(section => [...section.items]);
type Profile = Record<typeof fields[number], boolean>;

const labels = {
  en: {
    title: "Public church profile", ready: "Complete", missing: "Missing",
    hint: "Choose a section to edit. Only publish details intended for visitors.",
    unavailable: "Could not load the public profile checklist.", retry: "Retry",
    organizationName: "Organization name", address: "Street, postal code, city and country", email: "Contact email",
    phone: "Phone", socialLinks: "Social link", serviceHours: "Weekly service hours", logo: "Active light or dark logo",
    homepage: "Published, public homepage", enabled: "Public website enabled",
  },
  de: {
    title: "Öffentliches Gemeindeprofil", ready: "Vollständig", missing: "Fehlt",
    hint: "Wähle einen Bereich zum Bearbeiten. Veröffentliche nur Angaben, die für Besucher bestimmt sind.",
    unavailable: "Die Checkliste für das öffentliche Profil konnte nicht geladen werden.", retry: "Erneut versuchen",
    organizationName: "Name der Organisation", address: "Strasse, Postleitzahl, Ort und Land", email: "Kontakt-E-Mail",
    phone: "Telefon", socialLinks: "Social-Media-Link", serviceHours: "Wöchentliche Gottesdienstzeiten",
    logo: "Aktives helles oder dunkles Logo", homepage: "Veröffentlichte, öffentliche Startseite", enabled: "Öffentliche Website aktiviert",
  },
  fr: {
    title: "Profil public de l’église", ready: "Complet", missing: "Manquant",
    hint: "Choisissez une rubrique à modifier. Ne publiez que les informations destinées aux visiteurs.",
    unavailable: "Impossible de charger la liste de contrôle du profil public.", retry: "Réessayer",
    organizationName: "Nom de l’organisation", address: "Rue, code postal, ville et pays", email: "Adresse e-mail de contact",
    phone: "Téléphone", socialLinks: "Lien vers un réseau social", serviceHours: "Horaires hebdomadaires des cultes",
    logo: "Logo clair ou sombre actif", homepage: "Page d’accueil publiée et publique", enabled: "Site web public activé",
  },
  it: {
    title: "Profilo pubblico della chiesa", ready: "Completo", missing: "Mancante",
    hint: "Scegli una sezione da modificare. Pubblica solo le informazioni destinate ai visitatori.",
    unavailable: "Impossibile caricare la lista di controllo del profilo pubblico.", retry: "Riprova",
    organizationName: "Nome dell’organizzazione", address: "Via, codice postale, città e paese", email: "E-mail di contatto",
    phone: "Telefono", socialLinks: "Link a un social network", serviceHours: "Orari settimanali dei culti",
    logo: "Logo chiaro o scuro attivo", homepage: "Pagina iniziale pubblicata e pubblica", enabled: "Sito web pubblico attivo",
  },
};

export function HomeChurchProfile({ departmentId, revision, onOpenWebsite }: {
  departmentId: string;
  revision?: number;
  onOpenWebsite: (section: typeof sections[number]["id"]) => void;
}) {
  const language = getActiveLanguage();
  const text = labels[language];
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{ departmentId: string; profile?: Profile; failed?: boolean }>();
  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetch("/api/modules/website-pages/profile-completeness", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal,
    }).then(async response => {
      if ([401, 403, 404].includes(response.status)) {
        if (!signal.aborted) setSnapshot(undefined);
        return;
      }
      if (!response.ok) throw new Error();
      const profile = await response.json() as Profile;
      if (!profile || fields.some(field => typeof profile[field] !== "boolean")) throw new Error();
      if (!signal.aborted) setSnapshot({ departmentId, profile });
    }).catch(() => {
      if (!signal.aborted) setSnapshot({ departmentId, failed: true });
    });
    return () => controller.abort();
  }, [departmentId, revision, attempt]);

  if (!snapshot || snapshot.departmentId !== departmentId) return null;
  const profile = snapshot.profile;
  const completed = fields.filter(field => profile?.[field]).length;
  return <section className="directory-card community-upcoming-card" aria-label={text.title}>
    <div className="directory-heading">
      <div><h2>{text.title}</h2><p>{text.hint}</p></div>
      {profile && <strong>{completed}/{fields.length} · {Math.round(100 * completed / fields.length)}%</strong>}
    </div>
    {snapshot.failed && <div className="community-empty" role="alert">
      <p>{text.unavailable}</p>
      <button className="button button-secondary" type="button" onClick={() => setAttempt(value => value + 1)}>{text.retry}</button>
    </div>}
    {profile && <div className="community-upcoming-list">
      <progress aria-label={text.title} max={fields.length} value={completed} style={{ width: "100%", accentColor: "var(--green)" }} />
      {sections.map(section => <div key={section.id} style={{ paddingBottom: 12 }}>
        <button type="button" className="community-upcoming-button" onClick={() => onOpenWebsite(section.id)}
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBlock: 10 }}>
          <strong>{translateModuleMessage("website-pages", language, section.title)}</strong>
          <ArrowRight aria-hidden="true" size={16} />
        </button>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
          {section.items.map(field => <li key={field} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {profile[field] ? <CheckCircle2 size={16} color="var(--green)" aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
            <span className="sr-only">{profile[field] ? text.ready : text.missing}</span>
            <span>{text[field]}</span>
          </li>)}
        </ul>
      </div>)}
    </div>}
  </section>;
}
