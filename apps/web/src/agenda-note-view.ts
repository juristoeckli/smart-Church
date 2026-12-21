export const viewLabels = {
  en: ["My view", "All columns", "Only items with notes", "No matching notes."],
  de: ["Meine Ansicht", "Alle Spalten", "Nur Punkte mit Notizen", "Keine passenden Notizen."],
  fr: ["Ma vue", "Toutes les colonnes", "Éléments avec notes uniquement", "Aucune note correspondante."],
  it: ["La mia vista", "Tutte le colonne", "Solo elementi con note", "Nessuna nota corrispondente."],
};

export type NoteView = {
  focus: string; setFocus: (id: string) => void;
  preferred?: string; remember?: (id: string) => void;
};

export function readTeamPreference(key: string) {
  if (!key) return "";
  try {
    const value = window.sessionStorage.getItem(key) ?? "";
    return teamIds(value).length ? value : "";
  } catch { return ""; }
}

export function teamIds(focus: string): string[] {
  const valid = (id: unknown): id is string => typeof id === "string" && /^(local|import):.+/u.test(id);
  if (!focus.startsWith("teams:")) return valid(focus) ? [focus] : [];
  try {
    const ids: unknown = JSON.parse(focus.slice(6));
    return Array.isArray(ids) && ids.every(valid) ? [...new Set<string>(ids)] : [];
  } catch { return []; }
}

export function teamFocus(choices: { id: string }[]) {
  if (!choices.length) return "";
  return choices.length === 1 ? choices[0].id : "teams:" + JSON.stringify(choices.map(choice => choice.id));
}

export function teamSelection(choices: { id: string; label: string }[], focus: string) {
  const wanted = new Set(teamIds(focus));
  const selected = choices.filter(choice => wanted.has(choice.id));
  return {
    missing: Boolean(focus && (!wanted.size || selected.length !== wanted.size)),
    includes: (id: string) => !focus || wanted.has(id),
    label: selected.map(choice => choice.label).join(" + "),
  };
}

type Cue = { itemId: string; category: string; categoryKey?: string; note: string };

export function indexTeamCues(choices: { id: string; label: string }[], focus: string, local: Cue[], imported: Cue[]) {
  const selection = teamSelection(choices, focus);
  const groups = new Map<string, Cue[]>();
  function add(id: string, cue: Cue) {
    if (!selection.includes(id) || !cue.note.trim()) return;
    const group = groups.get(id) ?? [];
    group.push(cue);
    groups.set(id, group);
  }
  for (const cue of local) add("local:" + (cue.categoryKey ?? cue.category.toLowerCase()), cue);
  for (const cue of imported) add("import:" + cue.category, cue);

  const items = new Map<string, (Cue & { teamId: string })[]>();
  for (const choice of choices) {
    for (const cue of groups.get(choice.id) ?? []) {
      const notes = items.get(cue.itemId) ?? [];
      notes.push({ ...cue, teamId: choice.id, category: choice.label });
      items.set(cue.itemId, notes);
    }
  }
  return items;
}

export function missingNoteTeams(choices: { id: string; label: string }[], focus: string, entries: { teamId: string }[]) {
  const selected = new Set(teamIds(focus));
  const covered = new Set(entries.map(entry => entry.teamId));
  return choices.filter(team => (!focus || selected.has(team.id)) && !covered.has(team.id));
}

export function noteChoices(columns: { key: string; label: string }[], imported: string[]) {
  return [
    ...columns.map(column => ({ id: "local:" + column.key, label: column.label })),
    ...imported.map(label => ({ id: "import:" + label, label: label + " · ChurchTools" })),
  ];
}
