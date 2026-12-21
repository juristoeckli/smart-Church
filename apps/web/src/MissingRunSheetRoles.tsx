import { serviceRoleSlotLimit, type ServicePlanItem, type ServicePosition } from "@smart-church/contracts";
import { effectiveServicePlanRoles, roleKey } from "./service-plan-responsibility-ui";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";
import { getActiveLanguage, translate } from "./i18n";

export function MissingRunSheetRoles({ plan, positions, catalog, onChange }: {
  plan: ServicePlanItem[];
  positions: ServicePosition[];
  catalog: { roles: ServiceStaffingRole[]; loading: boolean; error: string; retry: () => void };
  onChange: (positions: ServicePosition[]) => void;
}) {
  const existing = new Set(positions.map(position => roleKey(position.name)));
  const missing = new Map<string, { name: string; titles: string[] }>();
  for (const item of plan) {
    if (item.isSectionHeading || item.songRestricted || !item.title.trim()) continue;
    for (const name of effectiveServicePlanRoles(item)) {
      const key = roleKey(name);
      if (existing.has(key)) continue;
      const entry = missing.get(key) ?? { name, titles: [] as string[] };
      entry.titles.push(item.title);
      missing.set(key, entry);
    }
  }
  if (!missing.size) return null;
  const [heading, local, full, failed] = {
    en: ["Run-sheet roles without positions", "Add vacant position", "Position limit reached", "Unable to check the role catalog."],
    de: ["Ablaufdienste ohne Position", "Freie Position hinzufügen", "Maximale Anzahl Positionen erreicht", "Dienstkatalog konnte nicht geprüft werden."],
    fr: ["Rôles du déroulé sans poste", "Ajouter un poste vacant", "Limite de postes atteinte", "Impossible de vérifier le catalogue des rôles."],
    it: ["Ruoli della scaletta senza posizione", "Aggiungi posto vacante", "Limite di posti raggiunto", "Impossibile verificare il catalogo dei ruoli."],
  }[getActiveLanguage()];
  const atLimit = positions.length >= serviceRoleSlotLimit;
  return <section className="stack">
    <strong>{heading} ({missing.size})</strong>
    {atLimit && <p role="status">{full} ({serviceRoleSlotLimit})</p>}
    {catalog.error && <p role="alert">{failed} <button type="button" className="button button-quiet" onClick={catalog.retry}>{translate("events.tryAgain")}</button></p>}
    {[...missing].map(([key, { name, titles }]) => {
      const matches = catalog.roles.filter(role => !role.archivedAt && roleKey(role.name) === key);
      return <div key={key} className="form-actions">
        <span data-no-translate><strong>{name}</strong> · {titles.join(", ")}</span>
        {catalog.loading ? <small>{translate("events.loading")}</small> : !catalog.error &&
          (matches.length ? matches : [undefined]).map(role => <button type="button" key={role?.id ?? key}
            className="button button-secondary" disabled={atLimit || name.length > 80}
            onClick={() => onChange([...positions, role ? { name: role.name, category: role.category,
              staffingRoleId: role.id, onlyAssignFromGroups: role.onlyAssignFromGroups } : { name }])}>
            {local}{role && <span data-no-translate> · {[role.category, role.name].filter(Boolean).join(" · ")}</span>}
          </button>)}
      </div>;
    })}
  </section>;
}
