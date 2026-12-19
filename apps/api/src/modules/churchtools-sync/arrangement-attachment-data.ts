import { createHash } from "node:crypto";
import { readProPresenter7Presentation } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { SaxesParser } from "saxes";
import { sourceDownload } from "./event-attachments.js";

export const arrangementAttachmentTable = "churchtools_migration_arrangement_attachment_copies";
export const arrangementProjectionFormats = {
  songbeamer: { label: "SongBeamer", column: "songbeamer_selected", extension: "sng", snapshotVersion: 2, protectCopies: false },
  propresenter7: { label: "ProPresenter 7", column: "propresenter7_selected", extension: "pro", snapshotVersion: 3, protectCopies: true },
  propresenter6: { label: "ProPresenter 6", column: "propresenter6_selected", extension: "pro6", snapshotVersion: 4, protectCopies: true },
} as const;
export type ArrangementProjectionFormat = keyof typeof arrangementProjectionFormats;
export type ArrangementAttachmentSnapshotVersion = 1 | typeof arrangementProjectionFormats[ArrangementProjectionFormat]["snapshotVersion"];
export const maxArrangementAttachmentSize = 10 * 1024 * 1024;
export const maxArrangementAttachmentBatch = 20 * 1024 * 1024;
export const maxArrangementAttachmentStorage = 64 * 1024 * 1024;

export async function lockArrangementAttachmentStorage(client: Pick<PoolClient, "query">, departmentId: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('churchtools-arrangement-files:' || $1::uuid::text,0))", [departmentId]);
}

const attachmentKinds = ["txt", "sng", "pdf", "mp3", "chordpro", "pro", "pro6"] as const;
const kinds = new Set<string>(attachmentKinds);
type AttachmentKind = typeof attachmentKinds[number];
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

function validProPresenter6(bytes: Buffer) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    const parser = new SaxesParser({ xmlns: true });
    let validRoot: boolean | undefined;
    parser.on("opentag", node => {
      validRoot ??= node.name === "RVPresentationDocument" && node.attributes.versionNumber?.value === "600";
    });
    parser.on("doctype", () => { throw new Error("Unexpected document type."); });
    parser.write(new TextDecoder(encoding, { fatal: true }).decode(bytes)).close();
    return validRoot === true;
  } catch { return false; }
}

export function validArrangementAttachment(name: string, bytes: Buffer) {
  const kind = fileKind(name);
  if (!kind || !bytes.length || bytes.length > maxArrangementAttachmentSize) return false;
  if (kind === "pdf") return /^%PDF-[12]\.[0-9]/.test(bytes.toString("ascii", 0, 8));
  if (kind === "mp3") return validMp3(bytes);
  if (kind === "pro6") return validProPresenter6(bytes);
  if (kind === "pro") {
    try { return Boolean(readProPresenter7Presentation(bytes)); }
    catch { return false; }
  }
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

export function validArrangementProjectionAttachment(format: ArrangementProjectionFormat, name: string, bytes: Buffer) {
  return fileKind(name) === arrangementProjectionFormats[format].extension && validArrangementAttachment(name, bytes);
}

export function validateArrangementAttachmentSnapshot(
  rows: readonly Record<string, unknown>[], version: ArrangementAttachmentSnapshotVersion = 1,
  sourceVersion = version,
) {
  if (!Array.isArray(rows)) throw new Error("Invalid arrangement attachment snapshot.");
  let total = 0;
  const projections = Object.values(arrangementProjectionFormats);
  const formats = projections.filter(format => format.snapshotVersion <= version);
  const unsupported = projections.filter(format => format.protectCopies && format.snapshotVersion > sourceVersion);
  const selections = new Set<string>();
  for (const row of rows) {
    const { name, bytes, file_data: data, arrangement_id: arrangementId } = row;
    for (const format of formats) {
      const selected = row[format.column];
      if (typeof selected !== "boolean") throw new Error("An arrangement attachment snapshot contains an invalid " + format.label + " selection.");
      if (!selected) continue;
      const key = format.column + ":" + String(arrangementId).toLowerCase();
      if (typeof arrangementId !== "string" || selections.has(key)
        || typeof name !== "string" || fileKind(name) !== format.extension || data === null) {
        throw new Error("An arrangement attachment snapshot contains an invalid " + format.label + " selection.");
      }
      selections.add(key);
    }
    const kind = typeof name === "string" ? fileKind(name) : undefined;
    const unsupportedFormat = unsupported.find(format => format.extension === kind);
    if (unsupportedFormat) throw new Error("An older ChurchTools snapshot cannot contain a " + unsupportedFormat.label + " file.");
    if (typeof name !== "string" || name.length > 160 || badFilename.test(name) || !kind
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
