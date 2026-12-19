import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { DepartmentProfile } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";

const labels = {
  en: { wedding: "Wedding anniversary location", milestones: "Every five years only", loadingWedding: "Loading wedding anniversaries…", choose: "Choose a location", location: "Birthday location", all: "All accessible locations", incomplete: "Some locations are unavailable.", loading: "Loading birthdays…" },
  de: { wedding: "Standort für Hochzeitstage", milestones: "Nur alle fünf Jahre", loadingWedding: "Hochzeitstage werden geladen…", choose: "Standort auswählen", location: "Standort für Geburtstage", all: "Alle zugänglichen Standorte", incomplete: "Einige Standorte sind nicht verfügbar.", loading: "Geburtstage werden geladen…" },
  fr: { wedding: "Site des anniversaires de mariage", milestones: "Tous les cinq ans uniquement", loadingWedding: "Chargement des anniversaires de mariage…", choose: "Choisir un site", location: "Site des anniversaires", all: "Tous les sites accessibles", incomplete: "Certains sites sont indisponibles.", loading: "Chargement des anniversaires…" },
  it: { wedding: "Sede degli anniversari di matrimonio", milestones: "Solo ogni cinque anni", loadingWedding: "Caricamento degli anniversari di matrimonio…", choose: "Scegli una sede", location: "Sede dei compleanni", all: "Tutte le sedi accessibili", incomplete: "Alcune sedi non sono disponibili.", loading: "Caricamento dei compleanni…" },
};
type Site = Pick<DepartmentProfile, "id" | "location">;
type PersonDate = { person: string; nextDate: string; years?: number | null; site: Site };
type Props = { wedding?: boolean; departmentId: string; departments: DepartmentProfile[]; openPeople: (id: string) => void };

function canReadDates(site: DepartmentProfile) {
  if (site.enabledModules && !site.enabledModules.includes("reports")) return false;
  return site.role === "site_admin" || (site.role === "member"
    && site.permissions?.some(permission => permission === "people_manage" || permission === "people_view_private")
    && site.modulePermissions?.reports?.some(grant => grant === "view" || grant === "manage"));
}

export function HomePeopleDates({ wedding = false, departmentId, departments, openPeople }: Props) {
  const sites = departments.filter(canReadDates).map(({id,location}) => ({id,location}));
  if (!sites.length) return null;
  const initial = sites.some(site => site.id === departmentId) ? departmentId : "";
  // App keys Overview by account and active location. Drop results on grant changes too.
  const scope = JSON.stringify(sites);
  return <DateSelection key={wedding + scope} wedding={wedding} initial={initial} sites={sites} openPeople={openPeople} />;
}

function DateSelection({ wedding, initial, sites, openPeople }: { wedding: boolean; initial: string; sites: Site[]; openPeople: Props["openPeople"] }) {
  const [milestones,setMilestones] = useState(false);
  const [selected,setSelected] = useState(initial);
  const t = labels[getActiveLanguage()];
  const scope = JSON.stringify(sites.filter(site => selected === "all" || site.id === selected));
  return <DateResults key={scope + milestones} wedding={wedding} milestones={milestones} scope={scope} selected={selected} openPeople={openPeople}>
    {(sites.length > 1 || !initial) && <label>{wedding ? t.wedding : t.location}
      <select value={selected} onChange={event => setSelected(event.target.value)}>
        {!initial && <option value="">{t.choose}</option>}
        {sites.length > 1 && <option value="all">{t.all}</option>}
        {sites.map(site => <option data-no-translate key={site.id} value={site.id}>{site.location}</option>)}
      </select>
    </label>}
    {wedding && <label><input type="checkbox" checked={milestones} onChange={event => setMilestones(event.target.checked)} /> {t.milestones}</label>}
  </DateResults>;
}

function DateResults({ wedding, milestones, scope, selected, openPeople, children }: {
  wedding: boolean; milestones: boolean; scope: string; selected: string; openPeople: Props["openPeople"]; children: React.ReactNode;
}) {
  const [result,setResult] = useState<{ entries: PersonDate[]; unavailable: number }>();
  const t = labels[getActiveLanguage()];
  const title = translate(wedding ? "overview.anniversaries" : "overview.birthdays");
  const report = wedding ? "upcoming-anniversaries" + (milestones ? "&milestones=5" : "") : "upcoming-birthdays";
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const sites: Site[] = JSON.parse(scope);
    const entries: PersonDate[] = [];
    let unavailable = 0;
    async function worker() {
      while (!controller.signal.aborted) {
        const site = sites.shift();
        if (!site) return;
        try {
          const response = await fetch("/api/modules/reports/run?reportKey=" + report, {
            headers: { "x-department-id": site.id }, signal: controller.signal, cache: "no-store",
          });
          if (!response.ok) { unavailable++; continue; }
          const data = await response.json() as { rows?: PersonDate[] };
          if (!Array.isArray(data.rows)) { unavailable++; continue; }
          for (const row of data.rows) {
            if (milestones && !(typeof row?.years === "number" && row.years > 0 && row.years % 5 === 0)) continue;
            if (typeof row?.person === "string" && typeof row.nextDate === "string")
              entries.push({person: row.person, nextDate: row.nextDate, years: row.years, site});
          }
        } catch { unavailable++; }
      }
    }
    void Promise.all(Array.from({length: Math.min(4,sites.length)}, worker)).then(() => {
      if (controller.signal.aborted) return;
      entries.sort((a,b) => a.nextDate.localeCompare(b.nextDate) || a.person.localeCompare(b.person) || a.site.id.localeCompare(b.site.id));
      setResult({entries: entries.slice(0,6), unavailable});
    });
    return () => controller.abort();
  }, [scope, selected, report, milestones]);
  if (!wedding && !children && result?.unavailable) return null;
  return <section className="directory-card community-upcoming-card" aria-label={title}>
    <div className="directory-heading">
      <div><h2>{title}</h2><p>{translate(wedding ? "overview.anniversariesHelp" : "overview.birthdaysHelp")}</p></div>
      {selected !== "all" && result && !result.unavailable &&
        <button className="button button-secondary" type="button" onClick={() => openPeople(selected)}>
          {translate("overview.openPeople")} <ArrowRight size={14} />
        </button>}
    </div>
    {children}
    {!selected ? null : !result ? <p role="status">{wedding ? t.loadingWedding : t.loading}</p> : <>
      {result.unavailable > 0 && <p role="status">{t.incomplete}</p>}
      {result.entries.length > 0 ? <div className="community-upcoming-list">
        {result.entries.map(({person,nextDate,years,site},index) =>
          <div className="community-upcoming-item" key={index}>
            <span className="community-upcoming-date">{formatUserDate(nextDate)}</span>
            <div><strong data-no-translate>{person}</strong>{wedding && years != null && <small>{translate("overview.yearsMarried").replace("{years}", String(years))}</small>}</div>
            {selected === "all" && <button className="button button-secondary" type="button"
              onClick={() => openPeople(site.id)} data-no-translate>{site.location} <ArrowRight size={14}/></button>}
          </div>)}
      </div> : !result.unavailable && <p className="community-empty">{translate(wedding ? "overview.noAnniversaries" : "overview.noBirthdays")}</p>}
    </>}
  </section>;
}
