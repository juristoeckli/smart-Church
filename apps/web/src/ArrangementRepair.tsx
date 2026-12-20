import { useState } from "react";
import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";
import { unavailableArrangementLabels } from "./service-plan-song-details";

const labels = {
  en: ["Review song arrangements", "Keep unchanged", "Apply to draft", "Existing timings and notes are preserved.", "Song unavailable", "Archived arrangement"],
  de: ["Liedarrangements prüfen", "Unverändert lassen", "In Entwurf übernehmen", "Zeiten und Notizen bleiben erhalten.", "Lied nicht verfügbar", "Archiviertes Arrangement"],
  fr: ["Vérifier les arrangements", "Conserver", "Appliquer au brouillon", "Les horaires et les notes sont conservés.", "Chant indisponible", "Arrangement archivé"],
  it: ["Verifica gli arrangiamenti", "Mantieni invariato", "Applica alla bozza", "Orari e note vengono mantenuti.", "Canto non disponibile", "Arrangiamento archiviato"],
};

type Props = {
  plan: ServicePlanItem[];
  songs: readonly WorshipSong[];
  disabled?: boolean;
  onApply: (plan: ServicePlanItem[]) => void;
};

export function ArrangementRepair({ plan, songs, disabled, onApply }: Props) {
  const catalog = new Map(songs.map(song => [song.id, song]));
  const language = getActiveLanguage();
  const [heading, keep, apply, help, missing, archived] = labels[language];
  const issues = plan.flatMap((item, index) => {
    if (!item.songId || item.songRestricted || item.isSectionHeading) return [];
    const song = catalog.get(item.songId);
    const version = song?.arrangements.find(candidate => candidate.id === item.arrangementId);
    if (song?.active && !item.arrangementUnavailable && (!item.arrangementId || version?.active)) return [];
    const reason = !song?.active ? missing : version && !version.active ? archived + " · " + version.name
      : unavailableArrangementLabels[language];
    const options = song?.active ? song.arrangements.filter(candidate => candidate.active) : [];
    const key = JSON.stringify([index, item.agendaItemId, item.songId, item.arrangementId, item.title, item.arrangementUnavailable]);
    return [{ index, key, reason, options, title: item.title || song?.title }];
  });
  const [draft, setDraft] = useState<{ plan: ServicePlanItem[]; choices: Record<string, string> }>();
  const choices = draft?.plan === plan ? draft.choices : {};
  if (!issues.length) return null;
  const replacements = new Map<number, string>();
  for (const row of issues) {
    const choice = choices[row.key];
    if (choice && row.options.some(option => option.id === choice)) replacements.set(row.index, choice);
  }
  return <details className="arrangement-repair directory-card">
    <summary>{heading} ({issues.length})</summary>
    <p>{help}</p>
    {issues.map(row => <label key={row.key}>
      <span data-no-translate>#{row.index + 1} · {row.title} · {row.reason}</span>
      {row.options.length > 0 && <select disabled={disabled} value={replacements.get(row.index) ?? ""}
        onChange={event => {
          const value = event.currentTarget.value;
          setDraft({ plan, choices: { ...choices, [row.key]: value } });
        }}>
        <option value="">{keep}</option>
        {row.options.map(option => <option key={option.id} value={option.id}>
          {[option.name, option.key, option.bpm && option.bpm + " BPM", option.timeSignature].filter(Boolean).join(" · ")}
        </option>)}
      </select>}
    </label>)}
    <button type="button" className="button button-secondary" disabled={disabled || !replacements.size}
      onClick={() => {
        onApply(plan.map((item, index) => {
          const arrangementId = replacements.get(index);
          return arrangementId ? { ...item, arrangementId, arrangementUnavailable: undefined } : item;
        }));
        setDraft(undefined);
      }}>{apply} ({replacements.size})</button>
  </details>;
}
