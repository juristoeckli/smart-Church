import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import type { WebsiteExternalBlock } from "@smart-church/contracts";
import "./website-losungen.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Mutation = { method: "PUT" | "DELETE"; body: object };
type Request = <Result>(scope: Scope, path: string, signal: AbortSignal, mutation?: Mutation) => Promise<Result>;
type Translate = (message: string) => string;
type Year = { year: number; revision: number; entryCount: number; importedAt: string | null };
type Encoding = "utf-8" | "windows-1252" | "iso-8859-15";
type Day = { date: string; losungReference: string; losungText: string; teachingReference: string; teachingText: string };
type Daily = { day: Day | null };
type YearList = { years: Year[]; expiredYears?: Year[] };
const maxSize = 2 * 1024 * 1024;
const publisher = "https://www.herrnhuter.de/";
const official = "https://www.losungen.de/";
const download = "https://www.losungen.de/download";
const terms = "https://www.losungen.de/digital/nutzungsbedingungen";
const invalidFile = "Choose a complete official Losungen TSV file for the selected year (maximum 2 MiB).";
export const emptyWebsiteLosungenBlock: WebsiteExternalBlock = { type: "external-service", label: "", provider: "losungen", url: official };

async function asBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function publisherLinks() {
  return <div className="website-losungen-attribution">
    <a href={publisher} target="_blank" rel="noopener noreferrer" data-no-translate>© Evangelische Brüder-Unität – Herrnhuter Brüdergemeine</a>
    <a href={official} target="_blank" rel="noopener noreferrer" data-no-translate>Weitere Informationen finden Sie hier</a>
    <a href="https://www.die-bibel.de/" target="_blank" rel="noopener noreferrer" data-no-translate>Bibeltexte: Lutherbibel · Deutsche Bibelgesellschaft</a>
  </div>;
}

export function WebsiteLosungenPreview({ block, scope, request, refresh, t }: {
  block: WebsiteExternalBlock; scope: Scope; request: Request; refresh: number; t: Translate;
}) {
  const { departmentId, csrfToken, language } = scope;
  const [result, setResult] = useState<{ departmentId: string; refresh: number; response: Daily | null } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void request<Daily>({ departmentId, csrfToken, language }, "/losungen/today", controller.signal)
      .then(response => { if (!controller.signal.aborted) setResult({ departmentId, refresh, response }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ departmentId, refresh, response: null }); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, request, refresh]);
  const current = result?.departmentId === departmentId && result.refresh === refresh ? result : null;
  const day = current?.response?.day;
  const date = day ? new Date(day.date + "T00:00:00Z") : null;
  return <section className="block website-losungen-preview">
    <h3 data-no-translate={Boolean(day || block.label)}>{day ? "Die Losungen" : block.label || t("Daily devotional")}</h3>
    {day && block.label && block.label !== "Die Losungen" && <p data-no-translate>{block.label}</p>}
    {!current ? <p role="status">{t("Loading…")}</p> : !day ? <p>{t(current.response ? "No Losungen data is available for today's date." : "Could not load today's Losungen.")}</p> : <>
      {date && Number.isFinite(date.getTime()) && <time dateTime={day.date}>{new Intl.DateTimeFormat(language ?? "en", { dateStyle: "long", timeZone: "UTC" }).format(date)}</time>}
      <h4>{t("Daily watchword")}</h4>
      <blockquote><p data-no-translate>{day.losungText}</p><cite data-no-translate>{day.losungReference}</cite></blockquote>
      <h4>{t("Teaching text")}</h4>
      <blockquote><p data-no-translate>{day.teachingText}</p><cite data-no-translate>{day.teachingReference}</cite></blockquote>
    </>}
    {day ? publisherLinks() : <a href={official} target="_blank" rel="noopener noreferrer">{t("Open Losungen website")}</a>}
  </section>;
}

export function WebsiteLosungen({ scope, request, t, onChanged }: {
  scope: Scope; request: Request; t: Translate; onChanged: () => void;
}) {
  const { departmentId, csrfToken, language } = scope;
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<{ departmentId: string; reload: number; list: YearList } | null>(null);
  const [loadFailure, setLoadFailure] = useState<{ departmentId: string; reload: number } | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [encoding, setEncoding] = useState<Encoding>("utf-8");
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileField = useRef<HTMLInputElement>(null);
  const inFlight = useRef<AbortController | null>(null);
  const list = data?.departmentId === departmentId && data.reload === reload ? data.list : null;
  const years = list?.years ?? null;
  const selected = years?.find(item => item.year === year) ?? years?.[1] ?? years?.[0] ?? null;
  const loadFailed = loadFailure?.departmentId === departmentId && loadFailure.reload === reload;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void request<YearList>({ departmentId, csrfToken, language }, "/losungen", controller.signal)
      .then(list => {
        if (!controller.signal.aborted) {
          setData({ departmentId, reload, list });
          setLoadFailure(null);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setLoadFailure({ departmentId, reload }); });
    return () => controller.abort();
  }, [open, reload, departmentId, csrfToken, language, request]);
  useEffect(() => () => inFlight.current?.abort(), []);

  function resetFile() {
    setFile(null);
    setAcknowledged(false);
    if (fileField.current) fileField.current.value = "";
  }
  function chooseFile(chosen: File | undefined) {
    setError("");
    setNotice("");
    if (chosen && (!chosen.size || chosen.size > maxSize)) {
      resetFile();
      setError(invalidFile);
      return;
    }
    setFile(chosen ?? null);
    setAcknowledged(false);
  }
  async function run(operation: (signal: AbortSignal) => Promise<Year>, success: string, fallback: string) {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation(controller.signal);
      if (!controller.signal.aborted) {
        setNotice(success);
        resetFile();
        setReload(value => value + 1);
        onChanged();
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function importSource(event: FormEvent) {
    event.preventDefault();
    if (busy || !selected || !file || !acknowledged) return;
    if (selected.entryCount && !window.confirm(t("Replace the imported Losungen data for this year?"))) return;
    void run(async signal => {
      const base64 = await asBase64(file);
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      return request<Year>(scope, "/losungen/" + selected.year, signal, { method: "PUT", body: {
        expectedRevision: selected.revision, acknowledged: true, encoding, base64,
      } });
    }, "Losungen data imported.", "Could not import the Losungen data.");
  }
  function removeSource(source: Year) {
    if (busy || !source.entryCount || !window.confirm(t("Remove the imported Losungen data for this year? The website will show the official link when no daily data is available."))) return;
    void run(signal => request<Year>(scope, "/losungen/" + source.year, signal, {
      method: "DELETE", body: { expectedRevision: source.revision },
    }), "Losungen data removed.", "Could not remove the Losungen data.");
  }

  return <details className="module-card website-losungen" onToggle={event => {
    setOpen(event.currentTarget.open);
    if (event.currentTarget.open) setReload(value => value + 1);
  }}>
    <summary>{t("Losungen daily devotional data")}</summary>
    {open && <section aria-label={t("Losungen daily devotional data")}>
      <p>{t("Import the official annual Losungen data to display the day's watchword and teaching text in website elements. The site uses its configured location time zone.")}</p>
      <p className="website-page-actions">
        <a href={download} target="_blank" rel="noopener noreferrer">{t("Download official Losungen data")}</a>
        <a href={terms} target="_blank" rel="noopener noreferrer">{t("Publisher terms of use")}</a>
      </p>
      <button type="button" disabled={busy} onClick={() => setReload(value => value + 1)}>{t("Refresh")}</button>
      {loadFailed ? <p role="alert">{t("Could not load the Losungen sources.")}</p> : !years ? <p role="status">{t("Loading…")}</p> : <>
        <table className="website-losungen-years">
          <thead><tr><th scope="col">{t("Year")}</th><th scope="col">{t("Daily entries")}</th><th scope="col">{t("Imported at")}</th></tr></thead>
          <tbody>{years.map(item => <tr key={item.year}>
            <th scope="row">{item.year}</th><td>{item.entryCount ? item.entryCount : t("No data")}</td>
            <td>{item.importedAt ? new Intl.DateTimeFormat(language ?? "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.importedAt)) : "—"}</td>
          </tr>)}</tbody>
        </table>
        <form onSubmit={importSource}>
          <fieldset disabled={busy || !selected} className="website-losungen-import">
            <label>{t("Year")}<select value={selected?.year ?? ""} onChange={event => { setYear(Number(event.target.value)); resetFile(); setError(""); setNotice(""); }}>
              {years.map(item => <option key={item.year} value={item.year}>{item.year}</option>)}
            </select></label>
            <label>{t("File encoding")}<select value={encoding} onChange={event => { setEncoding(event.target.value as Encoding); setAcknowledged(false); }}>
              <option value="utf-8">UTF-8</option><option value="windows-1252">Windows-1252</option><option value="iso-8859-15">ISO-8859-15</option>
            </select></label>
            <label>{t("Official Losungen TSV file")}<input ref={fileField} type="file" accept=".tsv,.txt,.csv,text/plain,text/tab-separated-values,text/csv" onChange={event => chooseFile(event.target.files?.[0])} /></label>
            <p>{t("Extract the publisher's tab-separated annual file from its ZIP archive. Select the complete UTF-8, Windows-1252 or ISO-8859-15 file (up to 2 MiB) for the selected year.")}</p>
            <p>{t("The file must include every date of the selected year and the following tab-separated publisher column names.")}</p>
            <code className="website-losungen-columns" data-no-translate>Datum · Wtag · Sonntag · Losungsvers · Losungstext · Lehrtextvers · Lehrtext</code>
            <label className="website-losungen-acknowledgment"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
              {t("I am authorized to publish the official Losungen data and agree to the publisher's terms.")}
            </label>
            <div className="website-page-actions">
              <button type="submit" disabled={!file || !acknowledged}>{t(selected?.entryCount ? "Replace Losungen data" : "Import Losungen data")}</button>
              <button type="button" disabled={!selected?.entryCount} onClick={() => { if (selected) removeSource(selected); }}>{t("Remove Losungen data")}</button>
            </div>
          </fieldset>
        </form>
        {!!list?.expiredYears?.length && <section className="website-losungen-expired">
          <h3>{t("Older imported Losungen data")}</h3>
          <p>{t("These private datasets are outside the current import period. You can remove them here.")}</p>
          <ul>{list.expiredYears.map(source => <li key={source.year}>
            <span>{source.year} · {source.entryCount} {t("Daily entries")}</span>
            <button type="button" disabled={busy} aria-label={t("Remove Losungen data") + " " + source.year} onClick={() => removeSource(source)}>{t("Remove Losungen data")}</button>
          </li>)}</ul>
        </section>}
      </>}
      {notice && <p role="status">{t(notice)}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </section>}
  </details>;
}
