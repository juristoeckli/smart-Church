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
    return /^(local|import):.+/u.test(value) ? value : "";
  } catch { return ""; }
}

export function noteChoices(columns: { key: string; label: string }[], imported: string[]) {
  return [
    ...columns.map(column => ({ id: "local:" + column.key, label: column.label })),
    ...imported.map(label => ({ id: "import:" + label, label: label + " · ChurchTools" })),
  ];
}
