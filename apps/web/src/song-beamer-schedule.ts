import type { ServiceEvent, ServicePlanItem, WorshipSong } from "@smart-church/contracts";


type ScheduleItem = Pick<ServicePlanItem, "title" | "section" | "songId" | "arrangementId" | "arrangementUnavailable" | "songRestricted" | "isSectionHeading">;
type LibrarySong = Pick<WorshipSong, "id" | "title" | "arrangements" | "defaultArrangementId">;
type ScheduleEntry = { caption: string; linkedSong?: boolean; color: string; filename?: string };
type PlanEvent = Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;

// SongBeamer uses Delphi text resources. Non-ASCII UTF-16 code units are emitted
// between quoted runs, which keeps the file usable without a locale-specific encoding.
function quotedText(value: string) {
  const text = value.replace(/[\ud800-\udfff]/gu, "\ufffd").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
  const runs = text.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) ?? [];
  return runs.map(run => /^[\x20-\x7e]/.test(run)
    ? "'" + run.replaceAll("'", "''") + "'"
    : run.split("").map(character => "#" + character.charCodeAt(0)).join("")).join("") || "''";
}

function libraryFilename(title: string | undefined) {
  const name = title?.trim();
  if (!name || name.length > 251 || /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]|[. ]$/.test(name) ||
      /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name)) return undefined;
  return name + ".sng";
}

function scheduleEntries(plan: readonly ScheduleItem[], songs: readonly LibrarySong[], includeArrangementNames: boolean) {
  const library = new Map(songs.map(song => [song.id, song]));
  const entries: ScheduleEntry[] = [];
  const identities = new Map<string, Set<string>>();
  let lastSection = "";
  for (const item of plan) {
    if (item.songRestricted) continue;
    if (item.isSectionHeading) {
      entries.push({ caption: item.title, color: "clGray" });
      lastSection = "";
      continue;
    }
    const section = item.section?.trim();
    if (section && section !== lastSection) {
      entries.push({ caption: section, color: "clGray" });
      lastSection = section;
    }
    const song = item.songId && !item.arrangementUnavailable ? library.get(item.songId) : undefined;
    const arrangement = includeArrangementNames && item.arrangementId
      ? song?.arrangements.find(candidate => candidate.active && candidate.id === item.arrangementId)?.name.trim() : undefined;
    const songTitle = includeArrangementNames && item.arrangementId && !arrangement ? undefined : song?.title.trim();
    const filename = libraryFilename(songTitle && arrangement ? songTitle + " - " + arrangement : songTitle);
    if (filename && song) {
      const key = fileKey(filename);
      const ids = identities.get(key) ?? new Set<string>();
      ids.add(JSON.stringify([song.id, item.arrangementId ?? song.defaultArrangementId]));
      identities.set(key, ids);
    }
    entries.push({ caption: item.title, linkedSong: Boolean(item.songId), color: filename ? "clBlue" : "clBlack", filename });
  }
  // A single file cannot represent different selections. Keep both cues as text.
  for (const entry of entries) {
    if (entry.filename && identities.get(fileKey(entry.filename))!.size > 1) {
      entry.filename = undefined;
      entry.color = "clBlack";
    }
  }
  return entries;
}

export function songBeamerTextOnlySongs(plan: readonly ScheduleItem[], songs: readonly LibrarySong[], includeArrangementNames: boolean) {
  return scheduleEntries(plan, songs, includeArrangementNames)
    .filter(entry => entry.linkedSong && !entry.filename).map(entry => entry.caption);
}

function scheduleText(entries: readonly ScheduleEntry[]) {
  const lines = ["object AblaufPlanItems: TAblaufPlanItems", "  items = <"];
  for (const [index, entry] of entries.entries()) {
    lines.push("    item", "      Caption = " + quotedText(entry.caption), "      Color = " + entry.color);
    if (entry.filename) lines.push("      FileName = " + quotedText(entry.filename));
    lines.push("      Props = []", index === entries.length - 1 ? "    end>" : "    end");
  }
  if (!entries.length) lines[1] += ">";
  lines.push("end", "");
  return lines.join("\r\n");
}

export function songBeamerSchedule(plan: readonly ScheduleItem[], songs: readonly LibrarySong[], includeArrangementNames = false) {
  return scheduleText(scheduleEntries(plan, songs, includeArrangementNames));
}

const fileKey = (filename: string) => filename.normalize("NFC").toLowerCase();

export async function songBeamerBundle(event: PlanEvent, songs: readonly LibrarySong[], includeArrangementNames: boolean, supplied: readonly File[]) {
  if (supplied.length > 100 || supplied.reduce((sum, file) => sum + file.size, 0) > 100 * 1024 * 1024) {
    throw new Error("Choose up to 100 song files with a combined size of 100 MB.");
  }
  const byName = new Map<string, File>();
  for (const file of supplied) {
    if (!/\.sng$/i.test(file.name) || !libraryFilename(file.name.slice(0, -4))) throw new Error(`“${file.name}” needs a portable .sng filename.`);
    const key = fileKey(file.name);
    if (byName.has(key)) throw new Error(`Choose only one file named “${file.name}”.`);
    byName.set(key, file);
  }
  const entries = scheduleEntries(event.timePlan ?? [], songs, includeArrangementNames);
  const archive = new Map<string, Uint8Array<ArrayBuffer>>();
  const matched = new Map<string, string>();
  const missingSongs = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.filename) continue;
    const key = fileKey(entry.filename);
    const existing = matched.get(key);
    if (existing) {
      entry.filename = existing;
      continue;
    }
    const file = byName.get(key);
    if (!file) {
      missingSongs.set(key, entry.filename);
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const start = bytes.subarray(0, 8192);
    const encoding = start[0] === 0xff && start[1] === 0xfe ? "utf-16le"
      : start[0] === 0xfe && start[1] === 0xff ? "utf-16be" : "utf-8";
    if (!/^#Title\s*=/im.test(new TextDecoder(encoding).decode(start))) {
      throw new Error(`“${file.name}” does not contain a SongBeamer song header.`);
    }
    matched.set(key, entry.filename);
    archive.set("Songs/" + entry.filename, bytes);
  }
  if (!matched.size) throw new Error("The selected files do not match any linked song filenames in this schedule.");
  const data = new TextEncoder().encode(scheduleText(entries));
  const { storedZip } = await import("./stored-zip");
  return { blob: storedZip(new Map([["Schedule.col", data], ...archive])), count: matched.size, missingSongs: [...missingSongs.values()] };
}

function download(event: PlanEvent, blob: Blob, extension: string) {
  const name = event.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().slice(0, 100);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = [event.eventDate, name, "SongBeamer"].filter(Boolean).join(" - ") + extension;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSongBeamerSchedule(event: PlanEvent, songs: readonly LibrarySong[], includeArrangementNames: boolean) {
  if (!event.timePlan?.length) return;
  download(event, new Blob([songBeamerSchedule(event.timePlan, songs, includeArrangementNames)], { type: "application/octet-stream" }), ".col");
}

export async function downloadSongBeamerBundle(event: PlanEvent, songs: readonly LibrarySong[], includeArrangementNames: boolean, supplied: readonly File[]) {
  const { blob, count, missingSongs } = await songBeamerBundle(event, songs, includeArrangementNames, supplied);
  download(event, blob, ".zip");
  return { count, missingSongs };
}
