import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";

const labels = {
  en: { title: "Recent Wiki pages", home: "Wiki homepage", retry: "Retry", error: "Could not load Wiki pages.", empty: "No Wiki pages available." },
  de: { title: "Aktuelle Wiki-Seiten", home: "Wiki-Startseite", retry: "Erneut versuchen", error: "Wiki-Seiten konnten nicht geladen werden.", empty: "Keine Wiki-Seiten verfügbar." },
  fr: { title: "Pages Wiki récentes", home: "Accueil du Wiki", retry: "Réessayer", error: "Impossible de charger les pages Wiki.", empty: "Aucune page Wiki disponible." },
  it: { title: "Pagine Wiki recenti", home: "Pagina iniziale Wiki", retry: "Riprova", error: "Impossibile caricare le pagine Wiki.", empty: "Nessuna pagina Wiki disponibile." },
};
export const wikiLabels = () => labels[getActiveLanguage()];
type Page = { id: string; title: string; updatedAt: string; isHomepage: boolean };

export function HomeWiki({ departmentId, openPage }: { departmentId: string; openPage: (id: string) => void }) {
  const t = wikiLabels();
  const [pages, setPages] = useState<Page[] | null>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/modules/wiki/pages?view=home&hideRedirects=true", {
          headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const rows = await response.json();
        if (!Array.isArray(rows)) throw new Error();
        if (!controller.signal.aborted) setPages(rows.slice(0, 6));
      } catch {
        if (!controller.signal.aborted) setPages(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [departmentId, revision]);

  return <section className="directory-card community-upcoming-card" aria-label={t.title} aria-busy={pages === undefined}>
    <div className="directory-heading"><h2>{t.title}</h2></div>
    {pages === null && <div role="status">{t.error} <button type="button" className="button button-secondary"
      onClick={() => { setPages(undefined); setRevision(value => value + 1); }}>{t.retry}</button></div>}
    {pages?.length === 0 && <p>{t.empty}</p>}
    <div className="community-upcoming-list">
      {pages?.map(page => <button key={page.id} className="button button-secondary community-upcoming-item" type="button"
        onClick={() => openPage(page.id)}>
        <span className="community-upcoming-date">{page.isHomepage ? t.home : formatUserDate(page.updatedAt)}</span>
        <strong data-no-translate style={{overflowWrap:"anywhere"}}>{page.title}</strong>
        <ArrowRight size={14} />
      </button>)}
    </div>
  </section>;
}
