import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";

export type ProjectionFormat = "songbeamer" | "propresenter7" | "propresenter6";
export const projectionExtensions: Record<ProjectionFormat, string> = {
  songbeamer: ".sng", propresenter7: ".pro", propresenter6: ".pro6",
};

const nameKey = (name: string) => name.normalize("NFC").toLowerCase();

export async function savedProjectionFiles(event: Pick<ServiceEvent, "timePlan">, songs: readonly WorshipSong[], departmentId: string,
  format: ProjectionFormat, includeArrangementNames: boolean, supplied: readonly File[]) {
  const files = [...supplied];
  const usedNames = new Set(files.map(file => nameKey(file.name)));
  let size = files.reduce((sum, file) => sum + file.size, 0);
  const library = new Map(songs.map(song => [song.id, song]));
  const lookedUp = new Set<string>();
  const extension = projectionExtensions[format];
  for (const item of event.timePlan ?? []) {
    if (!item.songId) continue;
    const song = library.get(item.songId);
    if (!song) continue;
    const active = song.arrangements.filter(arrangement => arrangement.active);
    const arrangement = item.arrangementId ? active.find(candidate => candidate.id === item.arrangementId)
      : active.length === 1 ? active[0] : undefined;
    if (!arrangement || lookedUp.has(arrangement.id)) continue;
    lookedUp.add(arrangement.id);
    const title = song.title.trim();
    const base = title + extension;
    const alternate = title + " - " + arrangement.name.trim() + extension;
    const filename = includeArrangementNames && item.arrangementId && arrangement.name.trim() ? alternate : base;
    const key = nameKey(filename);
    if (usedNames.has(key) || usedNames.has(nameKey(base)) || /[<>:"/\\|?*\u0000-\u001f\u007f]/.test(filename)) continue;
    const url = "/api/worship/arrangements/" + encodeURIComponent(arrangement.id) + "/projection-files/" + format + "/download";
    const response = await fetch(url, { headers: { "x-department-id": departmentId }, cache: "no-store" });
    if (!response.ok) {
      if (response.status === 404 || response.status === 503) continue;
      throw new Error("Could not read the saved projection files.");
    }
    const blob = await response.blob();
    size += blob.size;
    if (size > 100 * 1024 * 1024 || files.length >= 100) throw new Error("The projection bundle exceeds 100 files or 100 MB.");
    files.push(new File([blob], filename));
    usedNames.add(key);
  }
  return files;
}
