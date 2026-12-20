import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";

type LibrarySong = Pick<WorshipSong, "id" | "title" | "arrangements" | "defaultArrangementId">;
type Match = { title: string; arrangement?: string; file?: File; shared?: boolean; qualified?: boolean };
export const presentationKey = (name: string) => name.normalize("NFC").toLowerCase();

export function presentationMatches(plan: readonly ServicePlanItem[], songs: readonly LibrarySong[],
  files: ReadonlyMap<string, File>, extension: ".pro" | ".pro6") {
  const library = new Map(songs.map(song => [song.id, song]));
  const matches = new Map<ServicePlanItem, Match>();
  const selections = new Map<File, Set<string | undefined>>();
  const owners = new Map<File, Set<string>>();
  for (const entry of plan) {
    if (entry.songRestricted || entry.isSectionHeading || !entry.songId) continue;
    const song = library.get(entry.songId);
    const title = song?.title.trim();
    if (!song || !title) continue;
    const match: Match = { title };
    matches.set(entry, match);
    if (entry.arrangementUnavailable) continue;
    const active = song.arrangements.filter(row => row.active);
    const selected = active.find(row => row.id === (entry.arrangementId ?? song.defaultArrangementId))
      ?? (!entry.arrangementId && active.length === 1 ? active[0] : undefined);
    if (entry.arrangementId && !selected) continue;
    match.arrangement = selected?.name.trim();
    const qualified = match.arrangement ? files.get(presentationKey(title + " - " + match.arrangement + extension)) : undefined;
    const file = qualified ?? files.get(presentationKey(title + extension));
    if (!file) continue;
    match.file = file;
    match.qualified = Boolean(qualified);
    const variants = selections.get(file) ?? new Set<string | undefined>();
    variants.add(selected?.id);
    selections.set(file, variants);
    // A native ProPresenter 7 document can select multiple arrangements by name.
    const identity = extension === ".pro" && !qualified ? [song.id] : [song.id, selected?.id];
    const ids = owners.get(file) ?? new Set<string>();
    ids.add(JSON.stringify(identity));
    owners.set(file, ids);
  }
  for (const match of matches.values()) {
    if (!match.file) continue;
    if (owners.get(match.file)!.size > 1) delete match.file;
    else match.shared = selections.get(match.file)!.size > 1;
  }
  return matches;
}

type NativeArrangement = { id: string; name: string };

// null means the cue needs a placeholder. undefined leaves a standalone file unchanged.
export function nativeArrangement(match: Pick<Match, "arrangement" | "shared" | "qualified">,
  explicit: boolean, metadata: { arrangements: NativeArrangement[]; selected?: string }) {
  const name = match.arrangement?.trim();
  const choices = metadata.arrangements;
  const named = name ? choices.filter(row => presentationKey(row.name.trim()) === presentationKey(name)) : [];
  if (named.length === 1) return named[0];
  if (match.shared || (!match.qualified && explicit && choices.length)) return null;
  return choices.find(row => row.id === metadata.selected);
}
