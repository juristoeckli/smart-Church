import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { DepartmentProfile } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";

const labels = {
  en: { choose: "Choose a location", location: "Birthday location", all: "All accessible locations", incomplete: "Some locations are unavailable.", loading: "Loading birthdays…" },
  de: { choose: "Standort auswählen", location: "Standort für Geburtstage", all: "Alle zugänglichen Standorte", incomplete: "Einige Standorte sind nicht verfügbar.", loading: "Geburtstage werden geladen…" },
  fr: { choose: "Choisir un site", location: "Site des anniversaires", all: "Tous les sites accessibles", incomplete: "Certains sites sont indisponibles.", loading: "Chargement des anniversaires…" },
  it: { choose: "Scegli una sede", location: "Sede dei compleanni", all: "Tutte le sedi accessibili", incomplete: "Alcune sedi non sono disponibili.", loading: "Caricamento dei compleanni…" },
};
type Site = Pick<DepartmentProfile, "id" | "location">;
type Birthday = { person: string; nextDate: string; site: Site };
type Props = { departmentId: string; departments: DepartmentProfile[]; openPeople: (id: string) => void };

function canReadBirthdays(site: DepartmentProfile) {
  if (site.enabledModules && !site.enabledModules.includes("reports")) return false;
  return site.role === "site_admin" || (site.role === "member"
    && site.permissions?.some(permission => permission === "people_manage" || permission === "people_view_private")
    && site.modulePermissions?.reports?.some(grant => grant === "view" || grant === "manage"));
}

export function HomeBirthdays({ departmentId, departments, openPeople }: Props) {
  const sites = departments.filter(canReadBirthdays).map(({id,location}) => ({id,location}));
  if (!sites.length) return null;
  const initial = sites.some(site => site.id === departmentId) ? departmentId : "";
  // App keys Overview by account and active location. Drop results on grant changes too.
  const scope = JSON.stringify(sites);
  return <BirthdaySelection key={scope} initial={initial} sites={sites} openPeople={openPeople} />;
}

function BirthdaySelection({ initial, sites, openPeople }: { initial: string; sites: Site[]; openPeople: Props["openPeople"] }) {
  const [selected,setSelected] = useState(initial);
  const t = labels[getActiveLanguage()];
  const scope = JSON.stringify(sites.filter(site => selected === "all" || site.id === selected));
  return <BirthdayResults key={scope} scope={scope} selected={selected} openPeople={openPeople}>
    {(sites.length > 1 || !initial) && <label>{t.location}
      <select value={selected} onChange={event => setSelected(event.target.value)}>
        {!initial && <option value="">{t.choose}</option>}
        {sites.length > 1 && <option value="all">{t.all}</option>}
        {sites.map(site => <option data-no-translate key={site.id} value={site.id}>{site.location}</option>)}
      </select>
    </label>}
  </BirthdayResults>;
}

function BirthdayResults({ scope, selected, openPeople, children }: {
  scope: string; selected: string; openPeople: Props["openPeople"]; children: React.ReactNode;
}) {
  const [result,setResult] = useState<{ birthdays: Birthday[]; unavailable: number }>();
  const t = labels[getActiveLanguage()];
  const title = translate("overview.birthdays");
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const sites: Site[] = JSON.parse(scope);
    const birthdays: Birthday[] = [];
    let unavailable = 0;
    async function worker() {
      while (!controller.signal.aborted) {
        const site = sites.shift();
        if (!site) return;
        try {
          const response = await fetch("/api/modules/reports/run?reportKey=upcoming-birthdays", {
            headers: { "x-department-id": site.id }, signal: controller.signal, cache: "no-store",
          });
          if (!response.ok) { unavailable++; continue; }
          const data = await response.json() as { rows?: Birthday[] };
          if (!Array.isArray(data.rows)) { unavailable++; continue; }
          for (const row of data.rows.slice(0, 6)) {
            if (typeof row?.person === "string" && typeof row.nextDate === "string")
              birthdays.push({person: row.person, nextDate: row.nextDate, site});
          }
        } catch { unavailable++; }
      }
    }
    void Promise.all(Array.from({length: Math.min(4,sites.length)}, worker)).then(() => {
      if (controller.signal.aborted) return;
      birthdays.sort((a,b) => a.nextDate.localeCompare(b.nextDate) || a.person.localeCompare(b.person) || a.site.id.localeCompare(b.site.id));
      setResult({birthdays: birthdays.slice(0,6), unavailable});
    });
    return () => controller.abort();
  }, [scope, selected]);
  if (!children && result?.unavailable) return null;
  return <section className="directory-card community-upcoming-card" aria-label={title}>
    <div className="directory-heading">
      <div><h2>{title}</h2><p>{translate("overview.birthdaysHelp")}</p></div>
      {selected !== "all" && result && !result.unavailable &&
        <button className="button button-secondary" type="button" onClick={() => openPeople(selected)}>
          {translate("overview.openPeople")} <ArrowRight size={14} />
        </button>}
    </div>
    {children}
    {!selected ? null : !result ? <p role="status">{t.loading}</p> : <>
      {result.unavailable > 0 && <p role="status">{t.incomplete}</p>}
      {result.birthdays.length > 0 ? <div className="community-upcoming-list">
        {result.birthdays.map(({person,nextDate,site},index) =>
          <div className="community-upcoming-item" key={index}>
            <span className="community-upcoming-date">{formatUserDate(nextDate)}</span>
            <strong data-no-translate>{person}</strong>
            {selected === "all" && <button className="button button-secondary" type="button"
              onClick={() => openPeople(site.id)} data-no-translate>{site.location} <ArrowRight size={14}/></button>}
          </div>)}
      </div> : !result.unavailable && <p className="community-empty">{translate("overview.noBirthdays")}</p>}
    </>}
  </section>;
}
