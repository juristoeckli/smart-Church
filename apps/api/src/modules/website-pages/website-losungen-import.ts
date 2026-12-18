export const websiteLosungenEncodings = ["utf-8", "windows-1252", "iso-8859-15"] as const;
export type WebsiteLosungenEncoding = typeof websiteLosungenEncodings[number];
export const maxWebsiteLosungenUploadBytes = 2 * 1024 * 1024;
export const maxWebsiteLosungenEntriesBytes = 4 * 1024 * 1024;
export const maxWebsiteLosungenBase64Length = 4 * Math.ceil(maxWebsiteLosungenUploadBytes / 3);

type VerseFields = {
  losungReference: string; losungText: string; teachingReference: string; teachingText: string;
};
export type WebsiteLosungenEntries = Record<string, VerseFields>;
export type WebsiteLosungenDay = VerseFields & { date: string };
const header = ["Datum", "Wtag", "Sonntag", "Losungsvers", "Losungstext", "Lehrtextvers", "Lehrtext"] as const;
const verseFields = ["losungReference", "losungText", "teachingReference", "teachingText"] as const;

export function isWebsiteLosungenYear(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1900 && value <= 9999;
}

function yearDates(year: number) {
  const dates: string[] = [];
  for (const date = new Date(Date.UTC(year, 0, 1)); date.getUTCFullYear() === year; date.setUTCDate(date.getUTCDate() + 1)) {
    dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

function validVerseField(value: unknown, reference: boolean): value is string {
  if (typeof value !== "string" || !value.trim() || Array.from(value).length > (reference ? 160 : 4096)
    || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\uFFFD\p{Cs}]/u.test(value)) return false;
  return !reference || !/[\r\n\t\u2028\u2029]/.test(value);
}

export function normalizeWebsiteLosungenVerse(row: unknown): VerseFields | null {
  if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== verseFields.length
    || !verseFields.every(field => Object.hasOwn(row, field))) return null;
  const fields = row as Record<typeof verseFields[number], unknown>;
  const { losungReference, losungText, teachingReference, teachingText } = fields;
  if (!validVerseField(losungReference, true) || !validVerseField(losungText, false)
    || !validVerseField(teachingReference, true) || !validVerseField(teachingText, false)) return null;
  return { losungReference, losungText, teachingReference, teachingText };
}

/** Shared by import and standby validation; retains the publisher's actual reference and verse strings. */
export function normalizeWebsiteLosungenEntries(value: unknown, year: number): WebsiteLosungenEntries | null {
  if (!isWebsiteLosungenYear(year) || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const dates = yearDates(year);
  if (Object.keys(source).length !== dates.length) return null;
  const entries: WebsiteLosungenEntries = {};
  for (const date of dates) {
    if (!Object.hasOwn(source, date)) return null;
    const row = normalizeWebsiteLosungenVerse(source[date]);
    if (!row) return null;
    entries[date] = row;
  }
  return Buffer.byteLength(JSON.stringify(entries), "utf8") <= maxWebsiteLosungenEntriesBytes ? entries : null;
}

/** Tab-delimited CSV, including CRLF, legacy CR, quoted fields and escaped quotes. */
function tabularRows(text: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, closedQuote = false;
  function addField() {
    row.push(field);
    field = "";
    closedQuote = false;
    return row.length <= header.length;
  }
  function addRow() {
    if (!addField()) return false;
    if (row.length === 1 && row[0] === "") {
      row = [];
      return true;
    }
    if (row.length !== header.length || rows.length >= 367) return false;
    rows.push(row);
    row = [];
    return true;
  }
  for (let index = 0; index < text.length; index++) {
    const character = text[index]!;
    if (quoted) {
      if (character !== '"') field += character;
      else if (text[index + 1] === '"') { field += '"'; index++; }
      else { quoted = false; closedQuote = true; }
    } else if (character === "\t") {
      if (!addField()) return null;
    } else if (character === "\r" || character === "\n") {
      if (!addRow()) return null;
      if (character === "\r" && text[index + 1] === "\n") index++;
    } else if (closedQuote) return null;
    else if (character === '"' && field === "") quoted = true;
    else field += character;
  }
  if (quoted || ((row.length || field || closedQuote) && !addRow())) return null;
  return rows;
}

function canonicalDate(value: string, year: number) {
  const local = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const iso = local ? local[3] + "-" + local[2]!.padStart(2, "0") + "-" + local[1]!.padStart(2, "0") : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !iso.startsWith(String(year) + "-")) return null;
  const date = new Date(iso + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function parseWebsiteLosungenUpload(encoded: unknown, encoding: unknown, year: number): WebsiteLosungenEntries | null {
  if (!isWebsiteLosungenYear(year) || typeof encoding !== "string" || !websiteLosungenEncodings.some(value => value === encoding)
    || typeof encoded !== "string" || encoded.length < 4 || encoded.length > maxWebsiteLosungenBase64Length || encoded.length % 4 !== 0
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return null;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > maxWebsiteLosungenUploadBytes || bytes.toString("base64") !== encoded) return null;
  let text: string;
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); } catch { return null; }
  const parsed = tabularRows(text);
  if (!parsed) return null;
  const fields = parsed.shift();
  if (!fields || fields.length !== header.length || !header.every(name => fields.includes(name))) return null;
  const columns = Object.fromEntries(header.map(name => [name, fields.indexOf(name)])) as Record<typeof header[number], number>;
  const entries: WebsiteLosungenEntries = {};
  for (const row of parsed) {
    const date = canonicalDate(row[columns.Datum]!, year);
    if (!date || Object.hasOwn(entries, date)) return null;
    entries[date] = { losungReference: row[columns.Losungsvers]!, losungText: row[columns.Losungstext]!,
      teachingReference: row[columns.Lehrtextvers]!, teachingText: row[columns.Lehrtext]! };
  }
  return normalizeWebsiteLosungenEntries(entries, year);
}
