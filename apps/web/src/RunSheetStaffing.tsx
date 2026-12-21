import { Fragment, useLayoutEffect, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { roleKey } from "./service-plan-responsibility-ui";
import { orderStaffingPositions } from "./staffing-role-display";
import { getActiveLanguage } from "./i18n";

type Visit = {
  event: ServiceEvent;
  trigger: HTMLButtonElement;
  slots: number[];
  current: number;
};

export function useRunSheetStaffing(event: ServiceEvent | null) {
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

  function links(roles: string[]) {
    return roles.map((name, index) => {
      const key = roleKey(name);
      const slots = slotsByRole.get(key);
      return <Fragment key={index}>{index > 0 && ", "}{event && slots
        ? <button type="button" className="staffing-person-link" data-no-translate
            aria-label={show + " · " + name + " (" + slots.length + ")"}
            onClick={e => setVisit({ event, slots, current: 0, trigger: e.currentTarget })}>{name}</button>
        : name}</Fragment>;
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
  return { links, navigation, returnToCue, current: active?.slots[active.current] };
}
