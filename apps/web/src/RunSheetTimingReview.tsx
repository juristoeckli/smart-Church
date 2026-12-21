import { planArrangement, rehearsalSeconds } from "./service-plan-song-details";
import { isZeroDurationSong, liveSegments, timedRunSheet, type ServiceEvent, type WorshipSong } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";

const labels = {
  en: ["Review timing", "Overlap", "Gap", "Past event end"],
  de: ["Zeitplan prüfen", "Überschneidung", "Lücke", "Nach Veranstaltungsende"],
  fr: ["Vérifier les horaires", "Chevauchement", "Pause", "Après la fin"],
  it: ["Controlla orari", "Sovrapposizione", "Intervallo", "Oltre la fine"],
};

type Schedule = Pick<ServiceEvent, "timePlan" | "startTime" | "endTime" | "isAllDay">;
type Warning = { kind: 1 | 2 | 3; minutes: number; indices: number[]; fit?: number };

function clockMinutes(time?: string | null) {
  return time && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : NaN;
}

export function missingCueTimes(event: Schedule) {
  const times = new Map<number, string>();
  const plan = event.timePlan ?? [];
  if (event.isAllDay || plan.some(item => item.timing || item.sourceOffsetMinutes !== undefined)) return times;
  const start = clockMinutes(event.startTime);
  const finish = clockMinutes(event.endTime);
  const overnight = finish < start;
  let next = start;
  for (const [index, item] of plan.entries()) {
    if (item.isSectionHeading) continue;
    if (item.songRestricted) { next = NaN; continue; }
    if (item.startTime) {
      const fixed = clockMinutes(item.startTime);
      next = overnight && fixed <= finish ? fixed + 1440 : fixed;
    } else if (Number.isFinite(next)) {
      // Only fill a time that the saved event can interpret on the same day as the preview.
      const clock = next % 1440;
      if (next === clock + (overnight && clock <= finish ? 1440 : 0)) {
        times.set(index, String(Math.floor(clock / 60)).padStart(2, "0") + ":" + String(clock % 60).padStart(2, "0"));
      }
    }
    const duration = item.durationMinutes;
    if (!isZeroDurationSong(item)) next = duration && duration > 0 ? next + duration : NaN;
  }
  return times;
}

export function FillCueTimes({ event, apply }: { event: Schedule; apply: (times: Map<number, string>) => void }) {
  const times = missingCueTimes(event);
  if (!times.size) return null;
  const [title, hint, action] = {
    en: ["Fill missing start times", "Existing times stay fixed. A missing duration stops calculation until the next fixed start.", "Apply to draft"],
    de: ["Fehlende Startzeiten ergänzen", "Bestehende Zeiten bleiben fest. Ohne Dauer geht es erst beim nächsten festen Start weiter.", "Auf Entwurf anwenden"],
    fr: ["Compléter les heures de début", "Les heures existantes restent fixes. Sans durée, le calcul reprend au prochain début fixe.", "Appliquer au brouillon"],
    it: ["Completa gli orari di inizio", "Gli orari esistenti restano fissi. Senza durata, il calcolo riprende al prossimo orario fisso.", "Applica alla bozza"],
  }[getActiveLanguage()];
  return <details className="run-sheet-fill-times">
    <summary>{title} ({times.size})</summary>
    <p>{hint}</p>
    <DraftTimingImpact event={event} proposed={(event.timePlan ?? []).map((item, index) =>
      times.has(index) ? { ...item, startTime: times.get(index) } : item)} />
    <ul>{[...times].map(([index, time]) => <li key={index} data-no-translate>
      #{index + 1} · {time} · {event.timePlan?.[index].title}
    </li>)}</ul>
    <button type="button" className="button button-secondary" onClick={() => apply(times)}>{action}</button>
  </details>;
}

export function timingWarnings(event: Schedule) {
  const result: Warning[] = [];
  const plan = event.timePlan ?? [];
  if (event.isAllDay || !plan.length) return result;
  const start = clockMinutes(event.startTime);
  const finish = clockMinutes(event.endTime);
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
      result.push({ kind: 3, minutes: until - end, indices: [index],
        fit: !item.timing && item.sourceOffsetMinutes === undefined && duration && duration > 0 && end > row.start
          ? end - row.start : undefined });
    if (until > row.start && (!previous || until > previous.end)) previous = { index, end: until };
  }
  return result;
}

export function DraftTimingImpact({ event, proposed }: {
  event: Schedule;
  proposed: NonNullable<Schedule["timePlan"]>;
}) {
  // A gap belongs to the following cue even if a different item now ends last.
  const key = (warning: Warning) => warning.kind === 2 ? "gap:" + warning.indices[1]
    : [warning.kind, ...warning.indices].join(":");
  const current = new Map(timingWarnings(event).map(warning => [key(warning), warning.minutes]));
  const increased = timingWarnings({ ...event, timePlan: proposed }).filter(warning =>
    warning.minutes > (current.get(key(warning)) ?? 0));
  if (!increased.length) return null;
  const text = labels[getActiveLanguage()];
  return <div className="draft-timing-impact" role="status">
    <strong>{({
      en: "New or longer timing issues if applied", de: "Neue oder längere Zeitkonflikte bei Übernahme",
      fr: "Nouveaux écarts ou écarts accrus après application", it: "Nuovi problemi di orario o conflitti più lunghi se applicati",
    })[getActiveLanguage()]}</strong>
    <ul>{increased.map(warning => <li key={key(warning)}>
      {text[warning.kind]} · {warning.minutes} min · <bdi data-no-translate>
        {warning.indices.map(index => "#" + (index + 1) + " " + proposed[index].title).join(" / ")}
      </bdi>
    </li>)}</ul>
  </div>;
}

export function fitFixedSlots(event: Schedule) {
  const plan = event.timePlan ?? [];
  const changes = new Map<number, number>();
  if (event.isAllDay || plan.some(item => item.timing || item.sourceOffsetMinutes !== undefined || item.songRestricted))
    return changes;
  const start = clockMinutes(event.startTime);
  const finish = clockMinutes(event.endTime);
  const end = finish === start || !Number.isFinite(finish) ? Infinity : finish < start ? finish + 1440 : finish;
  const rows = timedRunSheet(event).filter(row => !isZeroDurationSong(row.item));
  for (const [i, row] of rows.entries()) {
    const duration = row.item.durationMinutes;
    if (!duration || duration <= 0 || row.start >= end) continue;
    const available = Math.min(end, rows[i + 1]?.start ?? Infinity) - row.start;
    if (available > 0 && available < duration) changes.set(plan.indexOf(row.item), available);
  }
  return changes;
}

function musicLengths(event: Schedule, songs: readonly WorshipSong[]) {
  const catalog = new Map(songs.map(song => [song.id, song]));
  const plan = event.timePlan ?? [];
  const lengths = new Map<number, number | null>();
  for (const { start, anchor, end } of liveSegments(plan)) {
    let seconds = 0;
    let unknown = false;
    for (let i = start; i < end; i++) {
      const cue = plan[i];
      if (cue.isSectionHeading) continue;
      if (cue.songRestricted) { unknown = true; continue; }
      if (!cue.songId) continue;
      const song = catalog.get(cue.songId);
      const arrangement = planArrangement(song, cue.arrangementUnavailable ? null : cue.arrangementId);
      const duration = song?.active && arrangement?.active && rehearsalSeconds(arrangement);
      if (!duration) unknown = true;
      else seconds += duration;
    }
    if (unknown || seconds) lengths.set(anchor, unknown ? null : seconds);
  }
  return lengths;
}

export function RunSheetTimingReview({ event, show, onFit, onFitAll, songs = [] }: {
  songs?: readonly WorshipSong[];
  onFitAll?: (changes: ReadonlyMap<number, number>) => void;
  onFit?: (index: number, minutes: number) => void;
  event: Schedule; show: (index: number, trigger: HTMLButtonElement) => void;
}) {
  const warnings = timingWarnings(event);
  if (!warnings.length) return null;
  const text = labels[getActiveLanguage()];
  const changes = onFitAll ? fitFixedSlots(event) : new Map<number, number>();
  const lengths = onFit || onFitAll ? musicLengths(event, songs) : new Map<number, number | null>();
  const [unknown, needs, skip] = {
    en: ["Song duration unknown", "Music needs at least", "Apply only changes that fit the music"],
    de: ["Lieddauer unbekannt", "Musik benötigt mindestens", "Nur Änderungen mit genug Zeit für die Musik übernehmen"],
    fr: ["Durée des chants inconnue", "Durée minimale des chants", "Appliquer uniquement les changements laissant assez de temps aux chants"],
    it: ["Durata dei brani sconosciuta", "Tempo minimo per i brani", "Applica solo le modifiche che lasciano tempo sufficiente ai brani"],
  }[getActiveLanguage()];
  function caution(index: number, minutes: number) {
    const seconds = lengths.get(index);
    if (seconds === null) return unknown;
    if (seconds && seconds > minutes * 60) return needs + " " + Math.ceil(seconds / 60) + " min";
    return "";
  }
  const fitting = new Map([...changes].filter(([index, minutes]) => !caution(index, minutes)));
  const [review, apply] = {
    en: ["Review shorter durations for fixed starts and event end", "Apply shorter durations to draft"],
    de: ["Kürzere Dauern für feste Startzeiten und Veranstaltungsende prüfen", "Kürzere Dauern im Entwurf übernehmen"],
    fr: ["Vérifier les durées réduites selon les débuts fixes et la fin prévue", "Appliquer les durées réduites au brouillon"],
    it: ["Verifica durate ridotte per orari fissi e fine evento", "Applica durate ridotte alla bozza"],
  }[getActiveLanguage()];
  return <details className="run-sheet-timing">
    <summary>{text[0]} ({warnings.length})</summary>
    <ul>{warnings.map(({ kind, minutes, indices, fit }, i) => <li key={i}>
      <strong>{text[kind]} · {minutes} min</strong>{" "}
      {indices.map(index => <button type="button" key={index} className="button button-quiet"
        onClick={e => show(index, e.currentTarget)} data-no-translate>
        #{index + 1} · {event.timePlan?.[index].title}
      </button>)}
      {onFit && fit && caution(indices[0], fit) && <strong> · {caution(indices[0], fit)} </strong>}
      {onFit && fit && <button type="button" className="button button-secondary" onClick={() => onFit(indices[0], fit)}>
        {{ en: "Shorten", de: "Kürzen", fr: "Raccourcir", it: "Accorcia" }[getActiveLanguage()]} #{indices[0] + 1} → {fit} min
      </button>}
    </li>)}</ul>
    {onFitAll && changes.size > 1 && <details className="fit-fixed-slots">
      <summary>{review} ({changes.size})</summary>
      <ul>{[...changes].map(([index, minutes]) => <li key={index}>
        <bdi data-no-translate>#{index + 1} · {event.timePlan?.[index].title}</bdi> · {event.timePlan?.[index].durationMinutes} → {minutes} min
        {caution(index, minutes) && <strong> · {caution(index, minutes)}</strong>}
      </li>)}</ul>
      {fitting.size > 0 && fitting.size < changes.size && <button type="button" className="button button-secondary"
        onClick={() => onFitAll(fitting)}>{skip} ({fitting.size})</button>}
      <button type="button" className="button button-secondary" onClick={() => onFitAll(changes)}>{apply}</button>
    </details>}
  </details>;
}
