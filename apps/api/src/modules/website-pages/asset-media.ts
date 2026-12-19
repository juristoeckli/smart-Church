const mp3Bitrates = {
  mpeg1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
  mpeg2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
} as const;
const mp3SampleRates = [44_100, 48_000, 32_000] as const;
const id3Flags = [0xc0, 0xe0, 0xf0] as const;

function byteView(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function id3v2End(file: Buffer): number | null {
  if (file.toString("latin1", 0, 3) !== "ID3") return 0;
  if (file.length < 10) return null;
  const version = file.readUInt8(3);
  const revision = file.readUInt8(4);
  const flags = file.readUInt8(5);
  const allowedFlags = id3Flags[version - 2];
  if (allowedFlags === undefined || revision === 0xff || (flags & ~allowedFlags) !== 0) return null;

  let size = 0;
  for (const byte of file.subarray(6, 10)) {
    if (byte >= 0x80) return null;
    size = size * 128 + byte;
  }
  const footer = version === 4 && (flags & 0x10) !== 0;
  const end = 10 + size + (footer ? 10 : 0);
  if (end > file.length) return null;
  if (footer && (file.toString("latin1", end - 10, end - 7) !== "3DI"
    || !file.subarray(end - 7, end).equals(file.subarray(3, 10)))) return null;
  return end;
}

function isId3v1Tail(file: Buffer, offset: number) {
  const remaining = file.length - offset;
  return (remaining === 128 && file.toString("latin1", offset, offset + 3) === "TAG")
    || (remaining === 355 && file.toString("latin1", offset, offset + 4) === "TAG+"
      && file.toString("latin1", offset + 227, offset + 230) === "TAG");
}

function mp3Frame(file: Buffer, offset: number) {
  if (offset + 4 > file.length || file.readUInt8(offset) !== 0xff) return null;
  const sync = file.readUInt8(offset + 1);
  const rate = file.readUInt8(offset + 2);
  const channel = file.readUInt8(offset + 3);
  const version = (sync >>> 3) & 3;
  const bitrateTable = version === 3 ? mp3Bitrates.mpeg1 : mp3Bitrates.mpeg2;
  const bitrate = bitrateTable[rate >>> 4];
  const baseSampleRate = mp3SampleRates[(rate >>> 2) & 3];
  if ((sync & 0xe0) !== 0xe0 || version === 1 || ((sync >>> 1) & 3) !== 1 || !bitrate || !baseSampleRate
    || (channel & 3) === 2) return null;

  const sampleRate = baseSampleRate / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const length = Math.floor((version === 3 ? 144_000 : 72_000) * bitrate / sampleRate) + ((rate >>> 1) & 1);
  const mono = (channel & 0xc0) === 0xc0;
  const sideInfoLength = version === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
  const crcLength = (sync & 1) === 0 ? 2 : 0;
  return length >= 4 + sideInfoLength + crcLength && offset + length <= file.length ? { length, sampleRate } : null;
}

/** Check complete MPEG Layer III frame boundaries and standard trailing ID3v1 metadata. */
export function isWebsitePageAudio(bytes: Uint8Array): boolean {
  const file = byteView(bytes);
  const audioStart = id3v2End(file);
  if (audioStart === null) return false;
  let sampleRate: number | undefined;
  let offset = audioStart;
  while (offset < file.length) {
    if (sampleRate && isId3v1Tail(file, offset)) return true;
    const frame = mp3Frame(file, offset);
    if (!frame || (sampleRate !== undefined && sampleRate !== frame.sampleRate)) return false;
    sampleRate = frame.sampleRate;
    offset += frame.length;
  }
  return sampleRate !== undefined;
}

type Box = { type: string; payload: number; end: number };

function* mp4Boxes(file: Buffer, start: number, end: number): Generator<Box | null> {
  let offset = start;
  while (offset < end) {
    if (offset + 8 > end) { yield null; return; }
    const type = file.toString("latin1", offset + 4, offset + 8);
    let size = file.readUInt32BE(offset);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) { yield null; return; }
      const extended = file.readBigUInt64BE(offset + 8);
      if (extended > BigInt(end - offset)) { yield null; return; }
      size = Number(extended);
      header = 16;
    } else if (size === 0) {
      if (start !== 0 || end !== file.length) { yield null; return; }
      size = end - offset;
    }
    if (type === "uuid") header += 16;
    if (size < header || size > end - offset) { yield null; return; }
    yield { type, payload: offset + header, end: offset + size };
    offset += size;
  }
}

const mp4Brand = /^(?:isom|iso[2-9]|mp4[12]|avc[13]|av01|hvc1|hev1|M4V |M4VH|M4VP|MSNV|dash|cmf[acsv])$/;
function mp4FileType(file: Buffer, { payload, end }: Box) {
  if (end - payload < 8 || (end - payload) % 4 !== 0) return false;
  // The second word is a version number, while the first and subsequent words are brands.
  if (mp4Brand.test(file.toString("latin1", payload, payload + 4))) return true;
  for (let offset = payload + 8; offset < end; offset += 4) {
    if (mp4Brand.test(file.toString("latin1", offset, offset + 4))) return true;
  }
  return false;
}

function uniqueMp4Children(file: Buffer, parent: Box, selected: readonly string[]) {
  const children = new Map<string, Box>();
  for (const child of mp4Boxes(file, parent.payload, parent.end)) {
    if (!child) return null;
    if (!selected.includes(child.type)) continue;
    if (children.has(child.type)) return null;
    children.set(child.type, child);
  }
  return children;
}

function validFullBox(file: Buffer, box: Box | undefined, sizeV0: number, sizeV1 = Number.POSITIVE_INFINITY) {
  if (!box || box.payload === box.end) return false;
  const version = file.readUInt8(box.payload);
  const length = box.end - box.payload;
  return version === 0 ? length >= sizeV0 : version === 1 && length >= sizeV1;
}

function hasVisualSample(file: Buffer, description: Box | undefined) {
  if (!description || !validFullBox(file, description, 8)) return false;
  const { payload, end } = description;
  const entryCount = file.readUInt32BE(payload + 4);
  let count = 0;
  let visual = false;
  for (const sample of mp4Boxes(file, payload + 8, end)) {
    if (!sample || ++count > entryCount) return false;
    // A VisualSampleEntry holds a data reference and its coded width and height.
    if (sample.end - sample.payload >= 78 && file.readUInt16BE(sample.payload + 6) > 0
      && file.readUInt16BE(sample.payload + 24) > 0 && file.readUInt16BE(sample.payload + 26) > 0) visual = true;
  }
  return visual && count === entryCount;
}

function hasMp4VideoTrack(file: Buffer, track: Box) {
  const headers = uniqueMp4Children(file, track, ["tkhd", "mdia"]);
  const media = headers?.get("mdia");
  if (!media || !validFullBox(file, headers?.get("tkhd"), 84, 96)) return false;
  const types = uniqueMp4Children(file, media, ["mdhd", "hdlr", "minf"]);
  const handler = types?.get("hdlr");
  const info = types?.get("minf");
  if (!handler || !info || !validFullBox(file, types?.get("mdhd"), 24, 36) || !validFullBox(file, handler, 24)
    || file.toString("latin1", handler.payload + 8, handler.payload + 12) !== "vide") return false;
  const details = uniqueMp4Children(file, info, ["vmhd", "stbl"]);
  const sampleTable = details?.get("stbl");
  if (!sampleTable || !validFullBox(file, details?.get("vmhd"), 12)) return false;
  return hasVisualSample(file, uniqueMp4Children(file, sampleTable, ["stsd"])?.get("stsd"));
}

function hasMp4Video(file: Buffer, movie: Box) {
  let header = false;
  let video = false;
  for (const child of mp4Boxes(file, movie.payload, movie.end)) {
    if (!child) return false;
    if (child.type === "mvhd") {
      if (header || !validFullBox(file, child, 100, 112)) return false;
      header = true;
    }
    if (child.type === "trak" && hasMp4VideoTrack(file, child)) video = true;
  }
  return header && video;
}

/** Check the MP4 box table, compatible brand, actual media data, and an ISO video track. */
export function isWebsitePageVideo(bytes: Uint8Array): boolean {
  const file = byteView(bytes);
  let type = false;
  let movie = false;
  let mediaData = false;
  for (const box of mp4Boxes(file, 0, file.length)) {
    if (!box) return false;
    if (box.type === "ftyp") {
      if (type || !mp4FileType(file, box)) return false;
      type = true;
    } else if (box.type === "moov") {
      if (movie || !hasMp4Video(file, box)) return false;
      movie = true;
    } else if (box.type === "mdat" && box.end > box.payload) {
      mediaData = true;
    }
  }
  return type && movie && mediaData;
}

export function parseWebsiteAssetRange(raw: string | undefined, total: number): "full" | { start: number; end: number } | null {
  if (!Number.isSafeInteger(total) || total < 1) return null;
  if (raw === undefined) return "full";
  const match = /^[\t ]*bytes=(\d*)-(\d*)[\t ]*$/i.exec(raw);
  if (!match || (!match[1] && !match[2])) return null;
  const last = total - 1;
  if (!match[1]) {
    const suffix = Number(match[2]);
    return suffix > 0 ? { start: Math.max(0, total - suffix), end: last } : null;
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), last) : last;
  return Number.isSafeInteger(start) && start <= end ? { start, end } : null;
}