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

export function teamSelection(choices: { id: string; label: string }[], focus: string) {
  const wanted = new Set(teamIds(focus));
  const selected = choices.filter(choice => wanted.has(choice.id));
  return {
    missing: Boolean(focus && (!wanted.size || selected.length !== wanted.size)),
    includes: (id: string) => !focus || wanted.has(id),
    label: selected.map(choice => choice.label).join(" + "),
  };
}

export function noteChoices(columns: { key: string; label: string }[], imported: string[]) {
  return [
    ...columns.map(column => ({ id: "local:" + column.key, label: column.label })),
    ...imported.map(label => ({ id: "import:" + label, label: label + " · ChurchTools" })),
  ];
}
