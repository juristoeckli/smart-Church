import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { storedZip } from "./stored-zip";

type Bytes = Uint8Array<ArrayBuffer>;
type PlanEvent = Pick<ServiceEvent, "title" | "timePlan">;
type LibrarySong = Pick<WorshipSong, "id" | "title" | "arrangements" | "defaultArrangementId">;
type Presentation = { bytes: Bytes; selectedArrangementId: string };
type PlaylistCue = { kind: "header"; title: string }
  | { kind: "document"; title: string; filename: string; selectedArrangementId: string };

const manifestName = "data.pro6pl";
const maxBundleBytes = 100 * 1024 * 1024;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const lookupKey = (name: string) => name.normalize("NFC").toLowerCase();
const freshUuid = () => crypto.randomUUID().toUpperCase();

function portablePresentationName(name: string) {
  return name.length > ".pro6".length && name.length <= 220 && /\.pro6$/i.test(name)
    && !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)
    && !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name);
}

async function readPresentation(file: File): Promise<Presentation> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (/<!DOCTYPE\b/i.test(text)) throw new Error("Unexpected document type.");
    const xml = new DOMParser().parseFromString(text, "application/xml");
    const root = xml.documentElement;
    if (xml.getElementsByTagName("parsererror").length || root.tagName !== "RVPresentationDocument"
      || root.getAttribute("versionNumber") !== "600") throw new Error("Unexpected presentation format.");
    const selected = root.getAttribute("selectedArrangementID") ?? "";
    return { bytes, selectedArrangementId: uuidPattern.test(selected) ? selected : "" };
  } catch {
    throw new Error(`“${file.name}” could not be read as a ProPresenter 6 presentation.`);
  }
}

const xmlText = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, "");

function playlistManifest(title: string, cues: readonly PlaylistCue[]) {
  // ProPresenter 6 playlist XML layout is corroborated by reference writer pp6create.
  const xml = new DOMParser().parseFromString('<RVPlaylistDocument versionNumber="600" os="1" buildNumber="100991749"/>', "application/xml");
  const root = xml.documentElement;
  function append(parent: Element, tag: string, attributes: Record<string, string>) {
    const child = xml.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) child.setAttribute(name, xmlText(value));
    parent.appendChild(child);
    return child;
  }
  const array = (parent: Element, name: string) => append(parent, "array", { rvXMLIvarName: name });
  const modifiedDate = new Date().toISOString();
  const commonNode = { smartDirectoryURL: "", modifiedDate, isExpanded: "false", hotFolderType: "2" };
  const rootNode = append(root, "RVPlaylistNode", {
    ...commonNode, displayName: "root", UUID: freshUuid(), type: "0", rvXMLIvarName: "rootNode",
  });
  const playlist = append(array(rootNode, "children"), "RVPlaylistNode", {
    ...commonNode, displayName: title, UUID: freshUuid(), type: "3",
  });
  const children = array(playlist, "children");
  for (const cue of cues) {
    const common = { UUID: freshUuid(), displayName: cue.title, actionType: "0", timeStamp: "0.000000", delayTime: "0.000000" };
    if (cue.kind === "header") {
      // The PP6 playlist header has no file reference or timer.
      append(children, "RVHeaderCue", {
        ...common, enabled: "1", color: "0.894117647058824 0.894117647058824 0.894117647058824 1",
        timerType: "0", countDownToTimeFormat: "0", allowOverrun: "false",
        timerUUID: "00000000-0000-0000-0000-000000000000", endTime: "No Limit", duration: "00:00:00",
      });
    } else {
      append(children, "RVDocumentCue", {
        ...common, filePath: cue.filename, selectedArrangementID: cue.selectedArrangementId, enabled: "false",
      });
    }
  }
  array(playlist, "events");
  array(rootNode, "events");
  array(root, "deletions");
  array(root, "tags");
  return new TextEncoder().encode('<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(xml));
}

export async function proPresenter6Playlist(event: PlanEvent, songs: readonly LibrarySong[], suppliedFiles: readonly File[]) {
  if (suppliedFiles.length > 100 || suppliedFiles.reduce((sum, file) => sum + file.size, 0) > maxBundleBytes) {
    throw new Error("Choose up to 100 ProPresenter 6 files with a combined size of 100 MB.");
  }
  const files = new Map<string, File>();
  for (const file of suppliedFiles) {
    if (!portablePresentationName(file.name)) throw new Error(`“${file.name}” needs a portable .pro6 filename.`);
    const key = lookupKey(file.name);
    if (files.has(key)) throw new Error(`Choose only one file named “${file.name}”.`);
    files.set(key, file);
  }
  const library = new Map(songs.map(song => [song.id, song]));
  const embedded = new Map<string, Presentation>();
  const cues: PlaylistCue[] = [];
  const missingSongs = new Set<string>();
  let lastSection = "";
  let pendingSection = "";
  function addCue(cue: PlaylistCue) {
    if (pendingSection && (cue.kind !== "header" || cue.title !== pendingSection)) {
      cues.push({ kind: "header", title: pendingSection });
    }
    pendingSection = "";
    cues.push(cue);
  }
  for (const entry of event.timePlan ?? []) {
    if (entry.isSectionHeading) {
      const title = entry.songRestricted ? "" : xmlText(entry.title).trim();
      pendingSection = "";
      lastSection = "";
      if (title) addCue({ kind: "header", title });
      continue;
    }
    const section = xmlText(entry.section ?? "").trim();
    if (section !== lastSection) {
      pendingSection = section;
      lastSection = section;
    }
    if (entry.songRestricted) continue;
    if (!entry.songId) {
      const title = xmlText(entry.title).trim();
      if (title) addCue({ kind: "header", title });
      continue;
    }
    const song = library.get(entry.songId);
    const name = song?.title.trim();
    const active = song?.arrangements.filter(arrangement => arrangement.active) ?? [];
    const arrangement = entry.arrangementId
      ? song?.arrangements.find(candidate => candidate.id === entry.arrangementId)
      : active.find(candidate => candidate.id === song?.defaultArrangementId) ?? (active.length === 1 ? active[0] : undefined);
    const arrangementName = arrangement?.name.trim();
    const qualified = name && arrangementName ? files.get(lookupKey(name + " - " + arrangementName + ".pro6")) : undefined;
    const allowBase = !entry.arrangementId || arrangement?.active;
    const file = qualified ?? (name && allowBase ? files.get(lookupKey(name + ".pro6")) : undefined);
    if (!file) {
      missingSongs.add(name || entry.title);
      continue;
    }
    let presentation = embedded.get(file.name);
    if (!presentation) {
      presentation = await readPresentation(file);
      embedded.set(file.name, presentation);
    }
    addCue({ kind: "document", title: entry.title, filename: file.name, selectedArrangementId: presentation.selectedArrangementId });
  }
  let blob: Blob | null = null;
  if (cues.length) {
    // The independent open-pro6plx reader resolves each cue's filePath from the ZIP root.
    const bundle = new Map<string, Bytes>([[manifestName, playlistManifest(event.title, cues)]]);
    for (const [name, entry] of embedded) bundle.set(name, entry.bytes);
    blob = storedZip(bundle);
  }
  return {
    blob,
    embeddedCount: embedded.size,
    playlistItemCount: cues.length,
    headerCount: cues.filter(cue => cue.kind === "header").length,
    missingSongs: [...missingSongs],
  };
}
