import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { getActiveLanguage } from "./i18n";

const labels = {
  en: { news: "ChurchTools News", sessions: "ChurchTools newcomer Q&A", blog: "Open blog", schedule: "View dates and register", description: "Find introductory sessions and ask the ChurchTools team your questions.", loading: "Loading articles…", error: "Articles are currently unavailable." },
  de: { news: "ChurchTools News", sessions: "ChurchTools Einsteiger-Fragerunden", blog: "Blog öffnen", schedule: "Termine und Anmeldung", description: "Finde Einführungen und stelle dem ChurchTools-Team deine Fragen.", loading: "Beiträge werden geladen…", error: "Beiträge sind momentan nicht verfügbar." },
  fr: { news: "Actualités ChurchTools", sessions: "Questions des débutants ChurchTools", blog: "Ouvrir le blog", schedule: "Voir les dates et s’inscrire", description: "Découvrez les séances d’initiation et posez vos questions à l’équipe ChurchTools.", loading: "Chargement des articles…", error: "Articles momentanément indisponibles." },
  it: { news: "Novità ChurchTools", sessions: "Domande per principianti ChurchTools", blog: "Apri il blog", schedule: "Vedi le date e iscriviti", description: "Scopri gli incontri introduttivi e fai domande al team di ChurchTools.", loading: "Caricamento degli articoli…", error: "Articoli al momento non disponibili." },
};
export const churchToolsLabels = () => labels[getActiveLanguage()];
type Article = { title: string; url: string };
const blog = "https://blog.church.tools/";
const schedule = "https://church.tools/de/seminare-und-webinare/";

export function HomeChurchToolsSessions() {
  const t = churchToolsLabels();
  return <section className="directory-card community-upcoming-card" aria-label={t.sessions}>
    <div className="directory-heading"><div><h2>{t.sessions}</h2><p>{t.description}</p></div></div>
    <a className="button button-secondary" href={schedule} target="_blank" rel="noopener noreferrer">{t.schedule} <ExternalLink size={14} /></a>
  </section>;
}

export function HomeChurchToolsNews({ departmentId }: { departmentId: string }) {
  const t = churchToolsLabels();
  const [articles, setArticles] = useState<Article[]>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/modules/notifications/churchtools-news", {
          headers: { "x-department-id": departmentId }, signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        const items = data.items.filter((item: Article) => typeof item?.title === "string" && item.title.trim()
          && typeof item.url === "string" && item.url.startsWith(blog)).slice(0, 5);
        if (!controller.signal.aborted) setArticles(items);
      } catch {
        if (!controller.signal.aborted) setArticles([]);
      }
    }
    void load();
    return () => controller.abort();
  }, [departmentId]);
  return <section className="directory-card community-upcoming-card" aria-label={t.news}>
    <div className="directory-heading"><h2>{t.news}</h2>
      <a className="button button-secondary" href={blog} target="_blank" rel="noopener noreferrer">{t.blog} <ExternalLink size={14} /></a>
    </div>
    {!articles?.length ? <p role="status">{articles ? t.error : t.loading}</p> :
      <div className="community-upcoming-list">{articles.map(({ title, url }) =>
        <a key={url} className="community-upcoming-item" href={url} target="_blank" rel="noopener noreferrer">
          <strong data-no-translate style={{overflowWrap:"anywhere"}}>{title}</strong><ExternalLink size={14} />
        </a>)}</div>}
  </section>;
}
