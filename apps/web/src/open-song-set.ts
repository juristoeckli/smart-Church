import type { ServiceEvent, ServicePlanItem, WorshipSong } from "@smart-church/contracts";

function xml(value: string) {
  return value.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function songReference(title?: string) {
  const filename = title?.trim();
  if (!filename || filename === "." || filename === ".." || /[<>:"/\\|?*\u0000-\u001f\u007f]/.test(filename)) return null;
  return filename;
}

export function openSongSet(plan: Pick<ServicePlanItem, "title" | "songId">[], songs: Pick<WorshipSong, "id" | "title">[]) {
  const songTitles = new Map(songs.map(({ id, title }) => [id, title]));
  return buildOpenSongSet(plan, item => {
    const name = item.songId ? songReference(songTitles.get(item.songId)) : null;
    return name ? { name } : undefined;
  });
}

type SongFileReference = { name: string; folder?: string };

function buildOpenSongSet<Item extends Pick<ServicePlanItem, "title">>(
  plan: readonly Item[], reference: (item: Item) => SongFileReference | undefined,
) {
  const groups = plan.map(item => {
    const song = reference(item);
    if (song) {
      const folder = song.folder ? ` path="${xml(song.folder)}"` : "";
      return `    <slide_group name="${xml(song.name)}" type="song"${folder}/>`;
    }
    const display = xml(item.title);
    return `    <slide_group name="${display}" type="custom" seconds="" loop="false">
      <title>${display}</title><subtitle/><notes/><slides><slide><body/></slide></slides>
    </slide_group>`;
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>', "<set>", "  <slide_groups>", ...groups, "  </slide_groups>", "</set>", ""].join("\n");
}

export function downloadOpenSongSet(event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">, songs: WorshipSong[]) {
  const plan = event.timePlan ?? [];
  if (!plan.length) return;
  startOpenSongDownload(new Blob([openSongSet(plan, songs)], { type: "application/octet-stream" }), openSongSetFilename(event));
}

function openSongSetFilename(event: Pick<ServiceEvent, "title" | "eventDate">) {
  const label = event.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().slice(0, 100);
  return [event.eventDate, label, "OpenSong"].filter(Boolean).join(" - ");
}

function startOpenSongDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const portableName = (name?: string) => {
  const safe = songReference(name);
  return safe && new TextEncoder().encode(safe).length <= 240 && !safe.endsWith(".")
    && !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(safe) ? safe : undefined;
};
const nameKey = (name: string) => name.normalize("NFC").toLowerCase();

function nativeSongDocument(bytes: ArrayBuffer) {
  const header = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  const encoding = header[0] === 0xff && header[1] === 0xfe ? "utf-16le"
    : header[0] === 0xfe && header[1] === 0xff ? "utf-16be" : "utf-8";
  const document = new DOMParser().parseFromString(new TextDecoder(encoding, { fatal: true }).decode(bytes), "application/xml");
  return !document.doctype && document.documentElement?.tagName === "song"
    && !document.getElementsByTagName("parsererror").length;
}

export async function openSongBundle(
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">, songs: readonly WorshipSong[], files: readonly File[],
  { arrangementNames, categoryNames }: { arrangementNames: boolean; categoryNames?: ReadonlyMap<string, string> },
) {
  const maxFile = 25 * 1024 * 1024;
  if (files.length > 100 || files.some(file => file.size > maxFile) || files.reduce((sum, file) => sum + file.size, 0) > 4 * maxFile) {
    throw new Error("Choose up to 100 OpenSong files, at most 25 MB each and 100 MB in total.");
  }
  const available = new Map<string, File>();
  for (const file of files) {
    const name = portableName(file.name.replace(/\.(?:xml|ost)$/i, ""));
    if (!name) throw new Error(`“${file.name}” needs a portable OpenSong filename.`);
    if (available.has(nameKey(name))) throw new Error(`Choose only one OpenSong file for “${name}”.`);
    available.set(nameKey(name), file);
  }
  const library = new Map(songs.filter(song => song.active).map(song => [song.id, song]));
  const archive = new Map<string, Uint8Array<ArrayBuffer>>();
  const references = new Map<ServicePlanItem, SongFileReference>();
  const matched = new Map<string, SongFileReference>();
  const arrangementKeys = new Map<string, string>();
  const missingSongs = new Set<string>();
  for (const item of event.timePlan ?? []) {
    const song = item.songId ? library.get(item.songId) : undefined;
    if (!song) continue;
    const active = song.arrangements.filter(row => row.active);
    const arrangement = active.find(row => row.id === (item.arrangementId ?? song.defaultArrangementId))
      ?? (!item.arrangementId && active.length === 1 ? active[0] : undefined);
    const base = song.title.trim();
    const name = portableName(arrangementNames && item.arrangementId && arrangement?.name.trim() ? base + " - " + arrangement.name.trim() : base);
    if (!name) { missingSongs.add(item.title); continue; }
    const folder = categoryNames ? [
      ...(song.categoryIds ?? []).map(id => categoryNames.get(id)), ...(song.categories ?? []),
    ].map(portableName).find(Boolean) : undefined;
    const path = folder ? `Songs/${folder}/${name}` : `Songs/${name}`;
    const key = nameKey(path);
    const arrangementKey = song.id + ":" + (arrangement?.id ?? song.defaultArrangementId ?? "");
    const alias = nameKey(name);
    if (arrangementKeys.has(alias) && arrangementKeys.get(alias) !== arrangementKey) {
      throw new Error(`Multiple agenda songs use the OpenSong reference “${name}”. Choose distinct arrangement filenames.`);
    }
    arrangementKeys.set(alias, arrangementKey);
    const previous = matched.get(key);
    if (previous) {
      references.set(item, previous);
      continue;
    }
    const reference = { name, folder };
    references.set(item, reference);
    matched.set(key, reference);
    const file = available.get(alias);
    if (!file) { missingSongs.add(folder ? `${folder}/${name}` : name); continue; }
    const bytes = await file.arrayBuffer();
    try {
      if (!nativeSongDocument(bytes)) throw new Error("Invalid OpenSong XML");
    } catch {
      throw new Error(`“${file.name}” is not a valid OpenSong song XML file.`);
    }
    archive.set(path, new Uint8Array(bytes));
  }
  if (!archive.size) throw new Error("No OpenSong files matched the song names in this agenda.");
  const name = portableName(openSongSetFilename(event)) ?? "OpenSong";
  const set = new TextEncoder().encode(buildOpenSongSet(event.timePlan ?? [], item => references.get(item)));
  const { storedZip } = await import("./stored-zip");
  return { blob: storedZip(new Map([[`Sets/${name}`, set], ...archive])), filename: name + ".zip",
    count: archive.size, missingSongs: [...missingSongs] };
}

export async function downloadOpenSongBundle(...options: Parameters<typeof openSongBundle>) {
  const { blob, filename, count, missingSongs } = await openSongBundle(...options);
  startOpenSongDownload(blob, filename);
  return { count, missingSongs };
}
