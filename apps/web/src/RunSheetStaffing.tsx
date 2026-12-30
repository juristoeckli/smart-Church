import { Fragment, useLayoutEffect, useState } from "react";
import { scheduledSongGroups, timedRunSheet } from "./live-run-sheet-schedule";
import { type ServiceEvent, type ServicePlanItem } from "@smart-church/contracts";
import { runSheetSections } from "./live-run-sheet-schedule";
import { effectiveServicePlanRoles, roleKey } from "./service-plan-responsibility-ui";
import { matchesTeamStaffing, staffingAssignment } from "./staffing-directory";
import { orderStaffingPositions } from "./staffing-role-display";
import { getActiveLanguage } from "./i18n";

export type CueStaffingIssue = { kind: "missing" | "unfilled" | "declined" | "awaiting"; label: string; team?: string; pendingIndexes?: number[]; open?: (trigger: HTMLButtonElement) => void };

type Visit = {
  event: ServiceEvent;
  trigger: HTMLButtonElement | HTMLSelectElement;
  slots: number[];
  current: number;
};

export function runSheetRoleCues(plan: ServicePlanItem[], timeAt: (item: ServicePlanItem, index: number) => string, viewerContactId?: string) {
  const direct: number[] = [];
  const sections = runSheetSections(plan);
  const cues = new Map<string, number[]>();
  plan.forEach((item, index) => {
    if (item.isSectionHeading || item.songRestricted) return;
    if (viewerContactId && item.responsibleContactIds?.includes(viewerContactId)) direct.push(index);
    for (const key of new Set(effectiveServicePlanRoles(item).map(roleKey))) {
      if (!key) continue;
      const indices = cues.get(key) ?? [];
      indices.push(index);
      cues.set(key, indices);
    }
  });
  return (name?: string) => (name === undefined ? direct : cues.get(roleKey(name)) ?? []).map(index => {
    const item = plan[index];
    const time = timeAt(item, index);
    const title = [sections.get(item), item.title].filter(Boolean).join(" · ");
    const label = ["#" + (index + 1), time, title].filter(Boolean).join(" · ");
    return { index, label, time, title, duration: item.durationMinutes, agendaItemId: item.agendaItemId };
  });
}

export function scheduledRoleCues(event: Pick<ServiceEvent, "timePlan" | "isAllDay" | "startTime" | "endTime" | "viewerAgendaContactId">) {
  const plan = event.timePlan ?? [];
  const slots = new Map(timedRunSheet(event).map(row => [row.item, row]));
  for (const [anchor, songs] of scheduledSongGroups(plan)) {
    const slot = slots.get(anchor);
    if (slot) for (const song of songs) slots.set(song, slot);
  }
  const times = plan.map(item => {
    const slot = slots.get(item);
    const clock = slot?.scheduledTime ?? slot?.item.startTime ?? item.startTime ?? "";
    const dayOffset = slot ? Math.floor(slot.start / 1440) : 0;
    const prefix = dayOffset ? (dayOffset > 0 ? "+" : "") + dayOffset + "d " : "";
    return { clock, dayOffset, display: prefix + clock };
  });
  const cues = runSheetRoleCues(plan, (_, index) => times[index].display, event.viewerAgendaContactId);
  return (name?: string) => cues(name).map(cue => ({ ...cue, ...times[cue.index] }));
}

export function useRunSheetStaffing(event: ServiceEvent | null, timeAt: (item: ServicePlanItem, index: number) => string,
  showCue: (index: number, trigger: HTMLButtonElement) => void, directory: ReadonlyMap<string, string>) {
  const [visit, setVisit] = useState<Visit>();
  const active = visit?.event === event ? visit : undefined;
  const [show, previous, next, back] = {
    en: ["Show staffing", "Previous position", "Next position", "Back to run sheet"],
    de: ["Besetzung anzeigen", "Vorherige Position", "Nächste Position", "Zurück zum Ablauf"],
    fr: ["Voir les affectations", "Poste précédent", "Poste suivant", "Retour au déroulé"],
    it: ["Mostra incarichi", "Posizione precedente", "Posizione successiva", "Torna alla scaletta"],
  }[getActiveLanguage()];
  const slotsByRole = new Map<string, number[]>();
  if (event?.timePlan?.length) for (const { position, index } of orderStaffingPositions(event.positions ?? [])) {
    const key = roleKey(position.name);
    if (!key) continue;
    const slots = slotsByRole.get(key) ?? [];
    slots.push(index);
    slotsByRole.set(key, slots);
  }
  useLayoutEffect(() => {
    if (!active) {
      if (visit) setVisit(undefined);
      return;
    }
    const row = document.getElementById("event-role-row-" + active.slots[active.current]);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
  }, [active, visit]);

  const plan = event?.timePlan ?? [];
  const roleCues = runSheetRoleCues(plan, timeAt);

  function items(name: string) {
    const indices = roleCues(name);
    if (!indices.length) return null;
    return <details className="staffing-role-description">
      <summary>{({ en: "Run-sheet items for this role", de: "Ablaufpunkte für diesen Dienst", fr: "Éléments du déroulé pour ce rôle", it: "Voci della scaletta per questo ruolo" })[getActiveLanguage()]} ({indices.length})</summary>
      {indices.map(({ index, label }) => {
        const item = plan[index];
        return <div key={item.agendaItemId ?? index}>
          <button type="button" className="staffing-person-link" data-no-translate onClick={e => {
            setVisit(undefined);
            showCue(index, e.currentTarget);
          }}>{label}</button>
        </div>;
      })}
    </details>;
  }

  function issues(roles: string[]) {
    const result: CueStaffingIssue[] = [];
    if (!event || event.cancelledAt) return result;
    for (const name of roles) {
      const slots = slotsByRole.get(roleKey(name));
      if (!slots) {
        result.push({ kind: "missing", label: name });
        continue;
      }
      for (const kind of ["unfilled", "declined", "awaiting"] as const) {
        const teams = new Map<string, number[]>();
        for (const index of slots) {
          const slot = event.positions![index];
          if (!matchesTeamStaffing(slot, kind)) continue;
          const team = slot.category?.trim() ?? "";
          const matches = teams.get(team) ?? [];
          matches.push(index);
          teams.set(team, matches);
        }
        for (const [team, matches] of teams) {
          const label = name + " · #" + matches.map(index => index + 1).join(", #");
          result.push({ kind, team, label, pendingIndexes: kind === "awaiting" ? matches : undefined,
            open: trigger => setVisit({ event, slots: matches, current: 0, trigger }) });
        }
      }
    }
    return result;
  }

  const [chooseSlot, vacant] = {
    en: ["Choose position", "Unassigned"], de: ["Position wählen", "Unbesetzt"],
    fr: ["Choisir un poste", "Non attribué"], it: ["Scegli posizione", "Non assegnato"],
  }[getActiveLanguage()];
  function links(roles: string[], category?: string) {
    return roles.map((name, index) => {
      const key = roleKey(name);
      const matching = slotsByRole.get(key);
      const slots = category === undefined ? matching : matching?.filter(slot =>
        roleKey(event?.positions?.[slot]?.category ?? "") === roleKey(category));
      const label = category === undefined ? name : category || "—";
      const scope = category === undefined ? name : name + " · " + label;
      if (!slots?.length) return <Fragment key={index}>{index > 0 && ", "}{label}</Fragment>;
      return <Fragment key={index}>{index > 0 && ", "}{event && slots
        ? <button type="button" className="staffing-person-link" data-no-translate
            aria-label={show + " · " + scope + " (" + slots.length + ")"}
            onClick={e => setVisit({ event, slots, current: 0, trigger: e.currentTarget })}>{label}</button>
        : name}
        {event && slots && slots.length > 1 && <select value="" aria-label={chooseSlot + " · " + scope}
          style={{ width: "auto", maxWidth: "100%" }} onChange={e => {
            const trigger = e.currentTarget;
            if (!trigger.value) return;
            const current = slots.indexOf(Number(trigger.value));
            if (current >= 0) setVisit({ event, slots, current, trigger });
          }}>
          <option value="" disabled>{chooseSlot}</option>
          {slots.map(slot => {
            const position = event.positions![slot];
            const { assignee } = staffingAssignment(position, directory);
            return <option key={slot} value={slot} data-no-translate>
              {["#" + (slot + 1), position.category, assignee || vacant].filter(Boolean).join(" · ")}
            </option>;
          })}
        </select>}
      </Fragment>;
    });
  }

  function returnToCue() {
    setVisit(undefined);
    const destination = active?.trigger.isConnected ? active.trigger : document.getElementById("event-detail-agenda");
    destination?.focus({ preventScroll: true });
    destination?.scrollIntoView({ block: "center" });
  }

  function navigation(index: number) {
    if (!active || active.slots[active.current] !== index) return null;
    const { current, slots } = active;
    return <div className="form-actions">
      {slots.length > 1 && <>
        <button type="button" className="button button-secondary" disabled={!current}
          onClick={() => setVisit({ ...active, current: current - 1 })}>{previous}</button>
        <span>{current + 1} / {slots.length}</span>
        <button type="button" className="button button-secondary" disabled={current === slots.length - 1}
          onClick={() => setVisit({ ...active, current: current + 1 })}>{next}</button>
      </>}
      <button type="button" className="button button-secondary" onClick={returnToCue}>{back}</button>
    </div>;
  }
  return { issues, items, links, navigation, returnToCue, current: active?.slots[active.current] };
}
