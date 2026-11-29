import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { storedZip } from "./stored-zip";

type Bytes = Uint8Array<ArrayBuffer>;
type LibrarySong = Pick<WorshipSong, "id" | "title" | "arrangements">;
type PlanEvent = Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const maxBundleBytes = 100 * 1024 * 1024;

function concat(...parts: Bytes[]) {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function varint(number: number) {
  const bytes: number[] = [];
  while (number > 127) {
    bytes.push((number & 127) | 128);
    number >>>= 7;
  }
  bytes.push(number);
  return Uint8Array.from(bytes);
}

const numberField = (field: number, value: number) => concat(varint(field << 3), varint(value));
const field = (id: number, value: Bytes) => concat(varint((id << 3) | 2), varint(value.length), value);
const textField = (id: number, value: string) => field(id, encoder.encode(value));
const uuidField = (id: number, value: string) => field(id, textField(1, value));
const freshUuid = () => crypto.randomUUID().toUpperCase();

function fields(bytes: Bytes, wanted: readonly number[]) {
  const result = new Map<number, Bytes[]>();
  let offset = 0;
  function readVarint() {
    let value = 0;
    for (let shift = 0; shift <= 63 && offset < bytes.length; shift += 7) {
      const byte = bytes[offset++];
      value += (byte & 127) * Math.pow(2, shift);
      if (byte < 128) return value;
    }
    throw new Error("Invalid ProPresenter field.");
  }
  while (offset < bytes.length) {
    const tag = readVarint();
    const number = Math.floor(tag / 8);
    if (!Number.isSafeInteger(tag) || !number || number > 0x1fffffff) throw new Error("Invalid ProPresenter field.");
    switch (tag % 8) {
      case 0: readVarint(); break;
      case 1: offset += 8; break;
      case 2: {
        const length = readVarint();
        const end = offset + length;
        if (!Number.isSafeInteger(end) || end > bytes.length) throw new Error("Invalid ProPresenter field.");
        if (wanted.includes(number)) {
          const value = bytes.subarray(offset, end);
          const existing = result.get(number);
          if (existing) existing.push(value);
          else result.set(number, [value]);
        }
        offset = end;
        break;
      }
      case 5: offset += 4; break;
      default: throw new Error("Invalid ProPresenter field.");
    }
    if (offset > bytes.length) throw new Error("Invalid ProPresenter field.");
  }
  return result;
}

function embeddedUuid(value: Bytes | undefined) {
  const raw = value && fields(value, [1]).get(1)?.[0];
  const id = raw ? decoder.decode(raw) : "";
  return uuidPattern.test(id) ? id : undefined;
}

function readPresentation(bytes: Bytes) {
  const data = fields(bytes, [2, 3, 10, 11]);
  const title = data.get(3)?.[0];
  if (!embeddedUuid(data.get(2)?.[0]) || !title || !decoder.decode(title).trim()) throw new Error("Invalid ProPresenter presentation.");
  const selected = embeddedUuid(data.get(10)?.[0]);
  const arrangements = (data.get(11) ?? []).flatMap(entry => {
    const arrangement = fields(entry, [1, 2]);
    const id = embeddedUuid(arrangement.get(1)?.[0]);
    const label = arrangement.get(2)?.[0];
    return id && label ? [{ id, name: decoder.decode(label) }] : [];
  });
  return { selected, arrangements };
}

function validName(name: string) {
  return name.length <= 220 && !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)
    && !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name);
}

const lookupKey = (name: string) => name.normalize("NFC").toLowerCase();

export async function proPresenter7Playlist(event: PlanEvent, songs: readonly LibrarySong[], suppliedFiles: readonly File[]) {
  if (suppliedFiles.length > 100 || suppliedFiles.reduce((sum, file) => sum + file.size, 0) > maxBundleBytes) {
    throw new Error("Choose up to 100 ProPresenter files with a combined size of 100 MB.");
  }
  const files = new Map<string, File>();
  for (const file of suppliedFiles) {
    if (!/\.pro$/i.test(file.name) || !validName(file.name)) throw new Error(`“${file.name}” needs a portable .pro filename.`);
    const key = lookupKey(file.name);
    if (files.has(key)) throw new Error(`Choose only one file named “${file.name}”.`);
    files.set(key, file);
  }
  const library = new Map(songs.map(song => [song.id, song]));
  const embedded = new Map<string, { bytes: Bytes; metadata: ReturnType<typeof readPresentation> }>();
  const missing = new Set<string>();
  const items: Bytes[] = [];
  const headerColor = new Uint8Array(20);
  const color = new DataView(headerColor.buffer);
  for (const [index, component] of [0.25, 0.45, 0.65, 1].entries()) {
    headerColor[index * 5] = 13 + index * 8; // RGBA values are fixed32 floats.
    color.setFloat32(index * 5 + 1, component, true);
  }
  const item = (name: string, kind: number, value: Bytes) => field(1,
    concat(uuidField(1, freshUuid()), textField(2, name), field(kind, value)));
  let lastSection = "";
  for (const entry of event.timePlan ?? []) {
    const section = entry.section?.trim();
    if (section && section !== lastSection) {
      items.push(item(section, 3, field(1, headerColor)));
      lastSection = section;
    }
    const song = entry.songId ? library.get(entry.songId) : undefined;
    const arrangement = song?.arrangements.find(candidate => candidate.id === entry.arrangementId)?.name.trim();
    const title = song?.title.trim();
    const file = title && ((arrangement && files.get(lookupKey(title + " - " + arrangement + ".pro"))) || files.get(lookupKey(title + ".pro")));
    if (!file) {
      if (entry.songId) missing.add(title || entry.title);
      items.push(item(entry.title, 8, new Uint8Array()));
      continue;
    }
    let presentation = embedded.get(file.name);
    if (!presentation) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        presentation = { bytes, metadata: readPresentation(bytes) };
        embedded.set(file.name, presentation);
      } catch {
        throw new Error(`“${file.name}” could not be read as a ProPresenter 7 presentation.`);
      }
    }
    const choices = presentation.metadata.arrangements;
    const selected = choices.find(candidate => arrangement && lookupKey(candidate.name) === lookupKey(arrangement))
      ?? choices.find(candidate => candidate.id === presentation.metadata.selected);
    const path = "file:///Library/Application%20Support/RenewedVision/ProPresenter/Songs/" + encodeURIComponent(file.name);
    const presentationData = concat(field(1, textField(1, path)), ...(selected
      ? [uuidField(2, selected.id), textField(5, selected.name)] : []));
    items.push(item(entry.title, 4, presentationData));
  }
  const playlist = (title: string, fieldNumber: number, contents: Bytes) =>
    concat(uuidField(1, freshUuid()), textField(2, title), numberField(3, 1), field(fieldNumber, contents));
  const named = playlist(event.title, 13, concat(...items));
  const root = playlist("PLAYLIST", 12, field(1, named));
  // PlaylistDocument uses a presentation type and a root playlist node.
  const version = textField(4, "335544354");
  const application = concat(numberField(1, 1), field(2, version), numberField(3, 1), field(4, version));
  const document = concat(field(1, application), numberField(2, 1), field(3, root));
  const bundle = new Map<string, Bytes>([["data", document]]);
  for (const [name, entry] of embedded) bundle.set(name, entry.bytes);
  return { blob: storedZip(bundle), missingSongs: [...missing], embeddedCount: embedded.size };
}
