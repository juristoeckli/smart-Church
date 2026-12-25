import { useState } from "react";
import { getActiveLanguage } from "./i18n";
import type { planSongFields } from "./service-plan-song-details";

type Fields = ReturnType<typeof planSongFields>;

function musicValues(fields: Fields) {
  return {key: fields.key?.trim() ?? "", bpm: String(fields.bpm ?? ""), meter: fields.meter?.trim() ?? ""};
}

export function useRehearsalFilters(entries: readonly {fields: Fields}[]) {
  const [music, setMusic] = useState({ key: "", bpm: "", meter: "" });
  const [keyLabel, meterLabel, anyValue] = {
    en: ["Key", "Time signature", "All"], de: ["Tonart", "Taktart", "Alle"],
    fr: ["Tonalité", "Mesure", "Tout"], it: ["Tonalità", "Metro", "Tutti"]
  }[getActiveLanguage()];
  const selections = entries.map(({fields}) => ({values: musicValues(fields)}));
  const facets = (["key", "bpm", "meter"] as const).map(field => {
    const options = [...new Set(selections.map(entry => entry.values[field]).filter(Boolean))]
      .sort((a,b) => a.localeCompare(b, undefined, {numeric:true}));
    const label = {key:keyLabel, bpm:"BPM", meter:meterLabel}[field];
    return {field, label, options};
  });
  const musicScope = facets.filter(({field}) => music[field]).map(({field,label}) => label + " " + music[field]).join(" · ");
  function matches(fields: Fields) {
    const values = musicValues(fields);
    return facets.every(({field}) => !music[field] || values[field] === music[field]);
  }
  const controls = facets.map(({field, label, options}) => (music[field] || options.length > 1 ||
      (options.length === 1 && selections.some(entry => !entry.values[field]))) &&
      <label key={field}>{label}
        <select data-song-field={field} value={music[field]} onChange={event => setMusic({...music, [field]: event.currentTarget.value})}>
          <option value="">{anyValue}</option>
          {music[field] && !options.includes(music[field]) && <option value={music[field]} disabled>{music[field]}</option>}
          {options.map(value => <option data-no-translate key={value} value={value}>{value}</option>)}
        </select>
      </label>);
  return { controls, matches, musicScope };
}
