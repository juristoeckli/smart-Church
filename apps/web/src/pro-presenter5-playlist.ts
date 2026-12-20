import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { storedZip } from "./stored-zip";

type LibrarySong = Pick<WorshipSong, "id" | "title" | "categories" | "categoryIds">
  & Partial<Pick<WorshipSong, "arrangements" | "defaultArrangementId">>;
type Chapter = Pick<ServiceEvent, "title" | "timePlan">;
type PlaylistCue = { title: string; filePath: string };
type PlaylistOptions = { categoryNames?: ReadonlyMap<string, string>; arrangementNames?: boolean };

const unsafeName = /[<>:"/\\|?*\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u;
const reservedName = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

function libraryName(value?: string) {
  const name = value?.trim();
  return name && !name.endsWith(".") && !unsafeName.test(name) && !reservedName.test(name)
    && new TextEncoder().encode(name).length <= 220 ? name : undefined;
}

function escapeAttribute(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    .replaceAll("\r", "&#13;").replaceAll("\n", "&#10;").replaceAll("\t", "&#9;");
}

function playlistDocument(title: string, cues: PlaylistCue[]) {
  const time = new Date().toISOString().replace(/\.\d{3}Z$/, "+0000");
  const metadata = [
    ["NSMutableString", "playlistUUID", crypto.randomUUID().toUpperCase()],
    ["NSMutableString", "playlistName", title],
    ["NSNumber", "playlistType", "3"],
    ["NSDate", "playlistModifiedDate", time],
  ];
  // ProPresenter 5 playlists use Foundation collections, unlike the later RVPlaylistNode documents.
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<RVPlaylistDocument versionNumber="500" creatorCode="0000000000" playlistType="0">',
    '  <playlists containerClass="NSMutableArray">',
    '    <NSMutableDictionary containerClass="NSMutableDictionary" serialization-array-index="0">',
    ...metadata.map(([element, key, value]) =>
      '      <' + element + ' serialization-dictionary-key="' + key + '" serialization-native-value="' + escapeAttribute(value) + '"/>'),
    '      <NSMutableArray containerClass="NSMutableArray" serialization-dictionary-key="playlistChildren">',
    ...cues.map((cue, index) => '        <RVDocumentCue serialization-array-index="' + index + '" enabled="1" delayTime="0" timeStamp="0"'
      + ' displayName="' + escapeAttribute(cue.title) + '" filePath="' + escapeAttribute(cue.filePath) + '"/>'),
    "      </NSMutableArray>",
    "    </NSMutableDictionary>",
    "  </playlists>",
    '  <deletions containerClass="NSMutableArray"/>',
    "</RVPlaylistDocument>",
    "",
  ].join("\n");
}

export function proPresenter5Playlist(event: Chapter, songs: readonly LibrarySong[], { categoryNames, arrangementNames = false }: PlaylistOptions = {}) {
  const library = new Map(songs.map(song => [song.id, song]));
  const candidates: (PlaylistCue & { key: string; songTitle: string })[] = [];
  const referenceByPath = new Map<string, string>();
  const collisions = new Set<string>();
  const missingSongs = new Set<string>();
  const omittedTextItems: string[] = [];

  for (const item of event.timePlan ?? []) {
    if (item.songRestricted) continue;
    if (item.isSectionHeading || !item.songId) {
      omittedTextItems.push(item.title);
      continue;
    }
    const song = library.get(item.songId);
    if (!song) {
      missingSongs.add("Unavailable song");
      continue;
    }
    const title = libraryName(song.title);
    const active = arrangementNames ? (song.arrangements ?? []).filter(arrangement => arrangement.active) : [];
    const arrangement = active.find(candidate => candidate.id === (item.arrangementId ?? song.defaultArrangementId))
      ?? (!item.arrangementId && active.length === 1 ? active[0] : undefined);
    const arrangementName = arrangement?.name.trim();
    if (item.arrangementUnavailable || !title || (arrangementNames && item.arrangementId && !arrangement) || (arrangement && !arrangementName)) {
      missingSongs.add(song.title);
      continue;
    }
    const name = arrangementName ? libraryName(title + " - " + arrangementName) : title;
    if (!name) {
      missingSongs.add(song.title);
      continue;
    }
    const category = categoryNames ? [
      ...(song.categoryIds ?? []).map(id => categoryNames.get(id)), ...(song.categories ?? []),
    ].map(libraryName).find(Boolean) : undefined;
    const filePath = (category ? category + "\\" : "") + name + ".pro5";
    const key = filePath.normalize("NFC").toLowerCase();
    const identity = JSON.stringify([song.id, arrangement?.id]);
    const previous = referenceByPath.get(key);
    if (previous && previous !== identity) collisions.add(key);
    referenceByPath.set(key, identity);
    candidates.push({ title: item.title.trim() || title, filePath, key, songTitle: song.title });
  }

  const cues = candidates.filter(cue => {
    if (!collisions.has(cue.key)) return true;
    missingSongs.add(cue.songTitle);
    return false;
  });
  const blob = cues.length ? storedZip(new Map([
    ["test.pro5pl/data.pro5pl", new TextEncoder().encode(playlistDocument(event.title, cues))],
  ])) : null;
  return { blob, referenceCount: cues.length, missingSongs: [...missingSongs], omittedTextItems };
}
