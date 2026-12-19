import type { Ref } from "react";

export type AbsenceReason = "holiday" | "illness" | "family" | "work" | "other";
export type AbsenceDraft = { startsOn: string; endsOn: string; reason: AbsenceReason };
export type AbsenceRecord = AbsenceDraft & { id: string; status: "active" | "cancelled"; createdAt: string; cancelledAt: string | null };
export const absenceReasons: Record<AbsenceReason, string> = {
  holiday: "Holiday", illness: "Illness", family: "Family", work: "Work", other: "Other",
};

export const isoDay = (value: Date) => value.toISOString().slice(0, 10);

export function newAbsenceDraft(): AbsenceDraft {
  const today = isoDay(new Date());
  return { startsOn: today, endsOn: today, reason: "holiday" };
}

export function AbsenceDateReasonFields({ draft, onChange, startDate }: {
  draft: AbsenceDraft; onChange: (value: AbsenceDraft) => void; startDate?: Ref<HTMLInputElement>;
}) {
  return <>
    <div className="event-absences-date-grid">
      <label>From<input ref={startDate} type="date" required value={draft.startsOn} onChange={event => {
        const startsOn = event.currentTarget.value;
        onChange({ ...draft, startsOn, endsOn: startsOn > draft.endsOn ? startsOn : draft.endsOn });
      }} /></label>
      <label>Through<input type="date" min={draft.startsOn} required value={draft.endsOn}
        onChange={event => onChange({ ...draft, endsOn: event.currentTarget.value })} /></label>
    </div>
    <label>Reason<select value={draft.reason} onChange={event => onChange({ ...draft, reason: event.currentTarget.value as AbsenceReason })}>
      {Object.entries(absenceReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
  </>;
}
