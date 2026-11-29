import type { ServiceEvent, ServicePlanItem, WorshipSong } from "@smart-church/contracts";

type ScheduleItem = Pick<ServicePlanItem, "title" | "section" | "songId" | "arrangementId">;
type LibrarySong = Pick<WorshipSong, "id" | "title" | "arrangements">;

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

export function songBeamerSchedule(plan: readonly ScheduleItem[], songs: readonly LibrarySong[], includeArrangementNames = false) {
  const library = new Map(songs.map(song => [song.id, song]));
  const entries: Array<{ caption: string; color: string; filename?: string }> = [];
  let lastSection = "";
  for (const item of plan) {
    const section = item.section?.trim();
    if (section && section !== lastSection) {
      entries.push({ caption: section, color: "clGray" });
      lastSection = section;
    }
    const song = item.songId ? library.get(item.songId) : undefined;
    const arrangement = includeArrangementNames && item.arrangementId
      ? song?.arrangements.find(candidate => candidate.id === item.arrangementId)?.name.trim() : undefined;
    const songTitle = song?.title.trim();
    const filename = libraryFilename(songTitle && arrangement ? songTitle + " - " + arrangement : songTitle);
    entries.push({ caption: item.title, color: filename ? "clBlue" : "clBlack", filename });
  }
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

export function downloadSongBeamerSchedule(
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">, songs: readonly LibrarySong[], includeArrangementNames: boolean,
) {
  if (!event.timePlan?.length) return;
  const name = event.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().slice(0, 100);
  const url = URL.createObjectURL(new Blob([songBeamerSchedule(event.timePlan, songs, includeArrangementNames)], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = [event.eventDate, name, "SongBeamer"].filter(Boolean).join(" - ") + ".col";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
