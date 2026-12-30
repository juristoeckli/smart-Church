import { Fragment, useState } from "react";
import { getActiveLanguage } from "./i18n";
import type { planSongFields } from "./service-plan-song-details";

type Fields = ReturnType<typeof planSongFields>;

function musicValues(fields: Fields) {
  return {key: fields.key?.trim() ?? "", bpm: String(fields.bpm ?? ""), meter: fields.meter?.trim() ?? ""};
}

export function useRehearsalFilters(entries: readonly {fields: Fields}[]) {
  const [music, setMusic] = useState({ key: "", bpm: "", meter: "" });
  const [bounds, setBounds] = useState({min:"", max:""});
  const [rangeLabel, from, to] = {
    en:["Tempo range", "Minimum BPM", "Maximum BPM"], de:["Tempobereich", "Minimale BPM", "Maximale BPM"],
    fr:["Plage de tempo", "BPM minimum", "BPM maximum"], it:["Intervallo di tempo", "BPM minimi", "BPM massimi"],
  }[getActiveLanguage()];
  const range = music.bpm === "range";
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
  const rangeScope = bounds.min && bounds.max ? bounds.min + "–" + bounds.max + " BPM"
    : bounds.min ? "≥ " + bounds.min + " BPM" : bounds.max ? "≤ " + bounds.max + " BPM"
    : {en:"Known tempo", de:"Bekanntes Tempo", fr:"Tempo connu", it:"Tempo noto"}[getActiveLanguage()];
  const musicScope = facets.filter(({field}) => music[field]).map(({field,label}) =>
    field === "bpm" && range ? rangeScope
      : label + " " + music[field]).join(" · ");
  function matches(fields: Fields) {
    const values = musicValues(fields);
    return facets.every(({field}) => {
      if (field === "bpm" && range) {
        const bpm = Number(values.bpm);
        return bpm > 0 && (!bounds.min || bpm >= Number(bounds.min)) && (!bounds.max || bpm <= Number(bounds.max));
      }
      return !music[field] || values[field] === music[field];
    });
  }
  const controls = facets.map(({field, label, options}) => (music[field] || options.length > 1 ||
      (options.length === 1 && selections.some(entry => !entry.values[field]))) &&
      <Fragment key={field}>
      <label>{label}
        <select data-song-field={field} value={music[field]} onChange={event => {
          if (field === "bpm") setBounds({min:"",max:""});
          setMusic({...music, [field]: event.currentTarget.value});
        }}>
          <option value="">{anyValue}</option>
          {field === "bpm" && <option value="range">{rangeLabel}</option>}
          {music[field] && !(field === "bpm" && range) && !options.includes(music[field]) && <option value={music[field]} disabled>{music[field]}</option>}
          {options.map(value => <option data-no-translate key={value} value={value}>{value}</option>)}
        </select>
      </label>
      {field === "bpm" && range && (["min","max"] as const).map(side => {
        const opposite = bounds[side === "min" ? "max" : "min"];
        return <label key={side}>{side === "min" ? from : to}
          <select data-song-field={"bpm-" + side} value={bounds[side]}
            onChange={event => setBounds({...bounds, [side]:event.currentTarget.value})}>
            <option value="">{anyValue}</option>
            {bounds[side] && !options.includes(bounds[side]) && <option disabled value={bounds[side]}>{bounds[side]}</option>}
            {options.map(value => <option key={value} value={value}
              disabled={Boolean(opposite) && (side === "min" ? Number(value) > Number(opposite) : Number(value) < Number(opposite))}>
              {value}
            </option>)}
          </select>
        </label>;
      })}
      </Fragment>);
  return { controls, matches, musicScope };
}
