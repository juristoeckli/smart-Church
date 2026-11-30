import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { sourceDownload } from "./event-attachments.js";

export const arrangementAttachmentTable = "churchtools_migration_arrangement_attachment_copies";
export const songBeamerSelectionColumn = "songbeamer_selected";
export const maxArrangementAttachmentSize = 10 * 1024 * 1024;
export const maxArrangementAttachmentBatch = 20 * 1024 * 1024;
export const maxArrangementAttachmentStorage = 64 * 1024 * 1024;

export async function lockArrangementAttachmentStorage(client: Pick<PoolClient, "query">, departmentId: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('churchtools-arrangement-files:' || $1::uuid::text,0))", [departmentId]);
}

const kinds = new Set(["txt", "sng", "pdf", "mp3", "chordpro"]);
type AttachmentKind = "txt" | "sng" | "pdf" | "mp3" | "chordpro";
export type SourceArrangementFile = { id: string; name: string; bytes: number | null; kind: AttachmentKind; url: URL; fingerprint: string };

const badFilename = /[\\/<>"|?*:\u0000-\u001f\u007f-\u009f]/u;
const controlText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function sourceId(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : undefined;
}

function fileKind(name: string) {
  const kind = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return name.lastIndexOf(".") > 0 && kinds.has(kind) ? kind as AttachmentKind : undefined;
}

export function readSourceArrangementFiles(arrangementPayload: unknown, filesPayload: unknown, instanceUrl: string, arrangementId: string) {
  const arrangement = object(object(arrangementPayload)?.data);
  const payload = object(filesPayload);
  const rows = payload?.data;
  const count = object(payload?.meta)?.count;
  if (sourceId(arrangement?.id) !== arrangementId || !Array.isArray(arrangement?.files)
    || arrangement.files.length > 100 || !Array.isArray(rows) || rows.length > 100
    || (payload?.meta != null && count !== rows.length)) throw new Error("Incomplete arrangement file metadata.");
  const embedded = new Set(arrangement.files.flatMap(raw => {
    const file = object(raw);
    return file?.domainType === "song_arrangement" && file.domainId === arrangementId && typeof file.fileUrl === "string"
      ? [file.fileUrl] : [];
  }));
  const instance = new URL(instanceUrl);
  const byId = new Set<string>();
  const files: SourceArrangementFile[] = [];
  for (const row of rows) {
    const file = object(row);
    const id = sourceId(file?.id);
    if (!id || byId.has(id) || file?.domainType !== "song_arrangement" || file.domainId !== arrangementId) {
      throw new Error("Mismatched arrangement file identity.");
    }
    byId.add(id);
    const name = typeof file.name === "string" ? file.name.trim() : "";
    const kind = fileKind(name);
    if (!kind || name.length > 160 || badFilename.test(name) || /www\./i.test(name)
      || file.type !== "file" || file.showOnlyWhenEditable !== false || file.securityLevelId !== null
      || typeof file.fileUrl !== "string" || !embedded.has(file.fileUrl)) continue;
    const size = file.size;
    if (size !== null && (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > maxArrangementAttachmentSize)) continue;
    const url = sourceDownload(file.fileUrl, instance, id);
    if (!url) continue;
    const revision = object(file.meta)?.modifiedDate;
    const fingerprint = createHash("sha256").update(JSON.stringify([id, name, size, url.href, file.filename, revision])).digest("hex");
    files.push({ id, name, bytes: size, kind, url, fingerprint });
  }
  return { files: files.sort((a, b) => a.id.localeCompare(b.id)), unavailableCount: rows.length - files.length };
}

function validMp3(bytes: Buffer) {
  let offset = 0;
  if (bytes.subarray(0, 3).toString("ascii") === "ID3") {
    if (bytes.length < 14 || ![2, 3, 4].includes(bytes[3]) || bytes.subarray(6, 10).some(value => value >= 128)) return false;
    offset = 10 + bytes[6] * 128 ** 3 + bytes[7] * 128 ** 2 + bytes[8] * 128 + bytes[9];
    if (bytes[3] === 4 && (bytes[5] & 0x10)) offset += 10;
  }
  const version = (bytes[offset + 1] >> 3) & 3;
  const layer = (bytes[offset + 1] >> 1) & 3;
  const bitrate = bytes[offset + 2] >> 4;
  const sampleRate = (bytes[offset + 2] >> 2) & 3;
  return offset + 4 < bytes.length && bytes[offset] === 0xff && (bytes[offset + 1] & 0xe0) === 0xe0
    && version !== 1 && layer === 1 && bitrate > 0 && bitrate < 15 && sampleRate !== 3;
}

export function validArrangementAttachment(name: string, bytes: Buffer) {
  const kind = fileKind(name);
  if (!kind || !bytes.length || bytes.length > maxArrangementAttachmentSize) return false;
  if (kind === "pdf") return /^%PDF-[12]\.[0-9]/.test(bytes.toString("ascii", 0, 8));
  if (kind === "mp3") return validMp3(bytes);
  const encoding = kind === "sng" && bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : kind === "sng" && bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (!text.trim() || controlText.test(text) || /^\s*<(?:!doctype\s|html\b|script\b)/i.test(text)) return false;
    if (kind === "sng") return /^#Title\s*=/im.test(text.slice(0, 8192));
    if (kind === "chordpro") {
      // ChordPro accepts a line directive or a bracketed chord beside lyrics.
      const directive = /^[ \t]*\{(?:title|t|subtitle|st|key|k|artist|composer|lyricist|copyright|meta|start_of_[a-z_0-9]+|end_of_[a-z_0-9]+|[se]o[cvbgt])(?:(?:[ \t]*:|[ \t]+)[^{}\r\n]*)?\}[ \t]*$/im;
      const chord = /\[[A-G][#b♯♭]?(?:m|min|maj|sus|dim|aug|add|omit|no|M|[0-9#b♯♭()+°ø.,-]){0,16}(?:\/[A-G][#b♯♭]?)?\]/u;
      return directive.test(text) || chord.test(text);
    }
    return true;
  } catch { return false; }
}

export function validateArrangementAttachmentSnapshot(rows: readonly Record<string, unknown>[], hasSelection = false) {
  if (!Array.isArray(rows)) throw new Error("Invalid arrangement attachment snapshot.");
  let total = 0;
  const selections = new Set<string>();
  for (const row of rows) {
    const { name, bytes, file_data: data, arrangement_id: arrangementId, songbeamer_selected: selected } = row;
    if (hasSelection && (typeof selected !== "boolean" || (selected && (
      typeof arrangementId !== "string" || selections.has(arrangementId.toLowerCase())
      || typeof name !== "string" || !/\.sng$/i.test(name) || data === null
    )))) throw new Error("An arrangement attachment snapshot contains an invalid SongBeamer selection.");
    if (selected === true && typeof arrangementId === "string") selections.add(arrangementId.toLowerCase());
    if (typeof name !== "string" || name.length > 160 || badFilename.test(name) || !fileKind(name)
      || typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 1 || bytes > maxArrangementAttachmentSize) {
      throw new Error("An arrangement attachment snapshot contains invalid file metadata.");
    }
    if (data === null) continue;
    const encodedSize = Math.ceil(bytes / 3) * 4;
    if (total + bytes > maxArrangementAttachmentStorage || typeof data !== "string"
      || data.length < encodedSize || data.length > encodedSize + Math.ceil(encodedSize / 76)) {
      throw new Error("Arrangement attachment snapshot exceeds its storage limit or has invalid data.");
    }
    const compact = data.replace(/\n/g, "");
    const decoded = Buffer.from(compact, "base64");
    if (decoded.length !== bytes || decoded.toString("base64") !== compact || !validArrangementAttachment(name, decoded)) {
      throw new Error("An arrangement attachment snapshot contains invalid file data.");
    }
    total += bytes;
  }
}
