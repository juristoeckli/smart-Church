import { useState } from "react";
import { updateServicePlanRoleReference } from "./StaffingRoleSlotCounts";
import { serviceRoleSlotLimit, type ServicePlanItem, type ServicePosition } from "@smart-church/contracts";
import { effectiveServicePlanRoles, roleKey } from "./service-plan-responsibility-ui";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";
import { getActiveLanguage, translate } from "./i18n";

// Search families also group distinct duties (e.g. camera and projection).
// Only suggest whole-name equivalents, keeping numbered and combined roles separate.
const roleAliases = [
  ["audio", "ton", "tontechnik", "sound", "sonorisation", "tecnico audio"],
  ["video", "bild", "bildtechnik", "videotechnik", "vidéo"],
  ["camera", "kamera", "caméra", "telecamera"],
  ["projection", "projektion", "proiezione"],
  ["livestream", "live stream", "live-stream", "streaming"],
  ["moderation", "modération", "moderazione", "moderator", "moderatorin"],
  ["predigt", "prediger", "predigerin", "preaching", "preacher", "prédication", "predicazione"],
  ["pastor", "pastorin", "pfarrer", "pfarrerin", "pasteur", "pasteure", "pastore"],
  ["piano", "klavier", "pianoforte"],
  ["guitar", "gitarre", "guitare", "chitarra"],
  ["drums", "schlagzeug", "batterie", "batteria"],
  ["choir", "chor", "chorale", "coro"],
];

export function existingRoleAlternatives(key: string, existing: ReadonlyMap<string, string>) {
  const group = roleAliases.find(names => names.includes(key));
  return group?.flatMap(alias => existing.has(alias) ? [existing.get(alias)!] : []) ?? [];
}

export function runSheetVacancy(name: string, role?: ServiceStaffingRole, template = false): ServicePosition {
  return role
    ? { name: role.name, category: role.category, staffingRoleId: role.id, ...(template ? {} : { onlyAssignFromGroups: role.onlyAssignFromGroups }) }
    : { name };
}

export function runSheetRoleGaps(plan: ServicePlanItem[], positions: ServicePosition[]) {
  const existing = new Map(positions.filter(position => position.name.trim()).map(position => [roleKey(position.name), position.name.trim()]));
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
  return { existing, missing };
}

export function MissingRunSheetRoles({ plan, positions, catalog, onChange, onRelink, template }: {
  template?: boolean;
  plan: ServicePlanItem[];
  positions: ServicePosition[];
  catalog: { roles: ServiceStaffingRole[]; loading: boolean; error: string; retry: () => void };
  onRelink?: (plan: ServicePlanItem[]) => void;
  onChange: (positions: ServicePosition[]) => void;
}) {
  const [undo, setUndo] = useState<{ before: ServicePlanItem[]; after: ServicePlanItem[]; roster: ServicePosition[]; summary: string }>();
  const [batch, setBatch] = useState<{ before: ServicePosition[]; after: ServicePosition[]; plan: ServicePlanItem[] }>();
  const undoBatch = batch?.after === positions && batch.plan === plan;
  const [similarReview, setSimilarReview] = useState<{ plan: ServicePlanItem[]; positions: ServicePosition[] }>();
  const includeSimilar = similarReview?.plan === plan && similarReview.positions === positions;
  const [targets, setTargets] = useState(new Map<string, string>());
  const canUndo = onRelink && undo && undo.after === plan && undo.roster === positions;
  const { existing, missing } = runSheetRoleGaps(plan, positions);
  if (!missing.size && !canUndo && !undoBatch) return null;
  const [addMany, revert] = {
    en: ["Add vacant positions", "Undo added positions"],
    de: ["Freie Positionen hinzufügen", "Hinzugefügte Positionen rückgängig machen"],
    fr: ["Ajouter les postes vacants", "Annuler les ajouts"],
    it: ["Aggiungi posizioni vacanti", "Annulla le aggiunte"],
  }[getActiveLanguage()];
  const vacancy = (name: string, role?: ServiceStaffingRole) => runSheetVacancy(name, role, template);
  const byRole = new Map([...missing.keys()].map(key => [key, catalog.roles.filter(role => !role.archivedAt && roleKey(role.name) === key)]));
  const similar = [...missing].filter(([key]) => !existing.has(targets.get(key) ?? "") &&
    existingRoleAlternatives(key, existing).length > 0);
  const additions = [...missing].flatMap(([key, { name }]) => {
    const matches = byRole.get(key)!;
    if (matches.length > 1 || name.length > 80 || existing.has(targets.get(key) ?? "") || (!includeSimilar && existingRoleAlternatives(key, existing).length > 0)) return [];
    return [vacancy(name, matches[0])];
  });
  const fits = positions.length + additions.length <= serviceRoleSlotLimit;
  const [choose, apply, restore] = {
    en: ["Choose existing position", "Link all listed items", "Undo role link"],
    de: ["Vorhandene Position wählen", "Alle aufgeführten Punkte verknüpfen", "Verknüpfung rückgängig machen"],
    fr: ["Choisir un poste existant", "Associer tous les éléments listés", "Annuler l’association"],
    it: ["Scegli posizione esistente", "Collega tutte le voci elencate", "Annulla collegamento"],
  }[getActiveLanguage()];
  const [heading, local, full, failed] = {
    en: ["Run-sheet roles without positions", "Add vacant position", "Position limit reached", "Unable to check the role catalog."],
    de: ["Ablaufdienste ohne Position", "Freie Position hinzufügen", "Maximale Anzahl Positionen erreicht", "Dienstkatalog konnte nicht geprüft werden."],
    fr: ["Rôles du déroulé sans poste", "Ajouter un poste vacant", "Limite de postes atteinte", "Impossible de vérifier le catalogue des rôles."],
    it: ["Ruoli della scaletta senza posizione", "Aggiungi posto vacante", "Limite di posti raggiunto", "Impossibile verificare il catalogo dei ruoli."],
  }[getActiveLanguage()];
  const applyLinks = {
    en: "Link selected roles", de: "Ausgewählte Dienste verknüpfen",
    fr: "Associer les rôles sélectionnés", it: "Collega i ruoli selezionati",
  }[getActiveLanguage()];
  const suggestLabel = {
    en: "Select suggested links", de: "Vorgeschlagene Verknüpfungen auswählen",
    fr: "Sélectionner les associations proposées", it: "Seleziona i collegamenti suggeriti",
  }[getActiveLanguage()];
  const suggestions = [...missing].flatMap(([key, { name }]) => {
    if (existing.has(targets.get(key) ?? "")) return [];
    const matches = existingRoleAlternatives(key, existing);
    return matches.length === 1 ? [{ name, target: matches[0] }] : [];
  });
  const links = [...missing].flatMap(([key, { name }]) => {
    const target = existing.get(targets.get(key) ?? "");
    return target ? [{ name, target }] : [];
  });
  const describe = (changes: typeof links) => changes.map(({ name, target }) => name + " → " + target).join(", ");
  function relink(changes: typeof links) {
    if (!onRelink || !changes.length) return;
    const after = changes.reduce((items, { name, target }) =>
      updateServicePlanRoleReference(items, positions, name, target), plan).map((item, index) =>
      item.isSectionHeading || item.songRestricted || !item.title.trim() ? plan[index] : item);
    setUndo({ before: plan, after, roster: positions, summary: describe(changes) });
    onRelink(after);
  }
  const atLimit = positions.length >= serviceRoleSlotLimit;
  return <section className="stack">
    {canUndo && <button type="button" className="button button-secondary" onClick={() => {
      onRelink(undo.before);
      setUndo(undefined);
    }}>{restore} · <span data-no-translate>{undo.summary}</span></button>}
    {missing.size > 0 && <strong>{heading} ({missing.size})</strong>}
    {onRelink && suggestions.length > 0 && <div className="form-actions">
      <button type="button" className="button button-secondary" onClick={() => {
        const next = new Map(targets);
        for (const { name, target } of suggestions) next.set(roleKey(name), roleKey(target));
        setTargets(next);
      }}>{suggestLabel} ({suggestions.length})</button>
      <span data-no-translate>{describe(suggestions)}</span>
    </div>}
    {onRelink && links.length > 1 && <div className="form-actions">
      <button type="button" className="button button-secondary" onClick={() => relink(links)}>
        {applyLinks} ({links.length})
      </button>
      <span data-no-translate>{describe(links)}</span>
    </div>}
    {undoBatch && <button type="button" className="button button-secondary" onClick={() => {
      onChange(batch.before);
      setBatch(undefined);
    }}>{revert}</button>}
    {!catalog.loading && !catalog.error && similar.length > 0 && <label>
      <input className="include-similar-vacancies" type="checkbox" checked={includeSimilar} onChange={e => setSimilarReview(e.currentTarget.checked ? { plan, positions } : undefined)} />
      {({ en: "Include similar roles when adding vacancies", de: "Ähnliche Dienste beim Hinzufügen berücksichtigen",
        fr: "Inclure les rôles similaires lors de l’ajout", it: "Includi ruoli simili quando aggiungi posti" })[getActiveLanguage()]}
      {" · "}<bdi data-no-translate>{similar.map(([, entry]) => entry.name).join(", ")}</bdi>
    </label>}
    {!catalog.loading && !catalog.error && additions.length > 1 && <div className="form-actions">
      <button type="button" className="button button-secondary" disabled={!fits} onClick={() => {
        const after = [...positions, ...additions];
        setBatch({ before: positions, after, plan });
        onChange(after);
      }}>{addMany} ({additions.length})</button>
      <span data-no-translate>{additions.map(position => position.name).join(", ")}</span>
      {!fits && !atLimit && <small role="status">{positions.length} + {additions.length} &gt; {serviceRoleSlotLimit}</small>}
    </div>}
    {missing.size > 0 && atLimit && <p role="status">{full} ({serviceRoleSlotLimit})</p>}
    {missing.size > 0 && catalog.error && <p role="alert">{failed} <button type="button" className="button button-quiet" onClick={catalog.retry}>{translate("events.tryAgain")}</button></p>}
    {[...missing].map(([key, { name, titles }]) => {
      const target = existing.get(targets.get(key) ?? "");
      const matches = byRole.get(key)!;
      return <div key={key} className="form-actions">
        <span data-no-translate><strong>{name}</strong> · {titles.join(", ")}</span>
        {onRelink && existing.size > 0 && <>
          <select aria-label={choose + " · " + name} value={target ? roleKey(target) : ""} onChange={e => {
            const selected = e.currentTarget.value;
            setTargets(previous => new Map(previous).set(key, selected));
          }}>
            <option value="">{choose}</option>
            {[...existing].map(([id, label]) => <option key={id} value={id} data-no-translate>{label}</option>)}
          </select>
          <button type="button" className="button button-secondary" disabled={!target} onClick={() => {
            if (!target) return;
            relink([{ name, target }]);
          }}>{apply} ({titles.length})</button>
        </>}
        {catalog.loading ? <small>{translate("events.loading")}</small> : !catalog.error &&
          (matches.length ? matches : [undefined]).map(role => <button type="button" key={role?.id ?? key}
            className="button button-secondary" disabled={atLimit || name.length > 80}
            onClick={() => onChange([...positions, vacancy(name, role)])}>
            {local}{role && <span data-no-translate> · {[role.category, role.name].filter(Boolean).join(" · ")}</span>}
          </button>)}
      </div>;
    })}
  </section>;
}
