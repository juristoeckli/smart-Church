import { isZeroDurationSong, timedRunSheet, type ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";

const labels = {
  en: ["Review timing", "Overlap", "Gap", "Past event end"],
  de: ["Zeitplan prüfen", "Überschneidung", "Lücke", "Nach Veranstaltungsende"],
  fr: ["Vérifier les horaires", "Chevauchement", "Pause", "Après la fin"],
  it: ["Controlla orari", "Sovrapposizione", "Intervallo", "Oltre la fine"],
};

type Schedule = Pick<ServiceEvent, "timePlan" | "startTime" | "endTime" | "isAllDay">;
type Warning = { kind: 1 | 2 | 3; minutes: number; indices: number[]; fit?: number };

export function timingWarnings(event: Schedule) {
  const result: Warning[] = [];
  const plan = event.timePlan ?? [];
  if (event.isAllDay || !plan.length) return result;
  const minutes = (time?: string | null) => time && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : NaN;
  const start = minutes(event.startTime);
  const finish = minutes(event.endTime);
  const end = finish < start ? finish + 1440 : finish;
  let previous: { index: number; end: number } | undefined;
  for (const row of timedRunSheet(event)) {
    const item = row.item;
    if (item.songRestricted) {
      previous = undefined;
      continue;
    }
    if (isZeroDurationSong(item)) continue;
    const index = plan.indexOf(item);
    // Live playback clips the end at the next cue. Review the original allocation instead.
    const duration = item.durationMinutes;
    const until = typeof duration === "number" && duration > 0 ? row.start + duration : row.end;
    if (previous && until > row.start) {
      const delta = row.start - previous.end;
      if (delta < 0) {
        const prior = plan[previous.index];
        const fit = (prior.durationMinutes ?? 0) + delta;
        result.push({ kind: 1, minutes: Math.min(previous.end, until) - row.start, indices: [previous.index, index],
          fit: !prior.timing && prior.sourceOffsetMinutes === undefined && fit > 0 ? fit : undefined });
      }
      if (delta > 0 && plan[previous.index].timing === item.timing)
        result.push({ kind: 2, minutes: delta, indices: [previous.index, index] });
    }
    if (item.timing !== "before-service" && finish !== start && until > end && until > row.start)
      result.push({ kind: 3, minutes: until - end, indices: [index] });
    if (until > row.start && (!previous || until > previous.end)) previous = { index, end: until };
  }
  return result;
}

export function RunSheetTimingReview({ event, show, onFit }: {
  onFit?: (index: number, minutes: number) => void;
  event: Schedule; show: (index: number, trigger: HTMLButtonElement) => void;
}) {
  const warnings = timingWarnings(event);
  if (!warnings.length) return null;
  const text = labels[getActiveLanguage()];
  return <details className="run-sheet-timing">
    <summary>{text[0]} ({warnings.length})</summary>
    <ul>{warnings.map(({ kind, minutes, indices, fit }, i) => <li key={i}>
      <strong>{text[kind]} · {minutes} min</strong>{" "}
      {indices.map(index => <button type="button" key={index} className="button button-quiet"
        onClick={e => show(index, e.currentTarget)} data-no-translate>
        #{index + 1} · {event.timePlan?.[index].title}
      </button>)}
      {onFit && fit && <button type="button" className="button button-secondary" onClick={() => onFit(indices[0], fit)}>
        {{ en: "Shorten", de: "Kürzen", fr: "Raccourcir", it: "Accorcia" }[getActiveLanguage()]} #{indices[0] + 1} → {fit} min
      </button>}
    </li>)}</ul>
  </details>;
}
