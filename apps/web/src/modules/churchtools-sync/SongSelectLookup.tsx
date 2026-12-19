import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { WorshipSong } from "@smart-church/contracts";
import { translate } from "../../i18n";
import "./SongSelectLookup.css";

type SongSelectItem = { ccliNumber: string; title: string; authors: string[]; copyrights: string[]; keys: string[]; bpm?: number };
type SearchMode = "title" | "number";
type Search = { mode: SearchMode; value: string; page: number };
type Results = { songs: SongSelectItem[]; page: number; hasMore: boolean };
type Metadata = Pick<WorshipSong, "title" | "authors" | "copyright" | "defaultKey" | "bpm" | "ccliNumber">;
const numberPattern = /^[1-9]\d{0,11}$/;
const lookupPath = "/api/modules/sync/churchtools/songselect";
const friendlyErrors = {
  connector_unconfigured: "events.songSelectNotConfigured",
  connector_disabled: "events.songSelectConnectorDisabled",
  connector_changed: "events.songSelectConnectorChanged",
  songselect_reconnect: "events.songSelectReconnect",
  churchtools_access_denied: "events.songSelectAccessDenied",
  songselect_content_unavailable: "events.songSelectContentUnavailable",
  songselect_search_incomplete: "events.songSelectSearchIncomplete",
  songselect_unavailable: "events.songSelectUnavailable",
} as const;

function metadataText(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, limit).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
}

function textList(value: unknown, limit: number) {
  return Array.isArray(value) ? value.map(item => metadataText(item, limit)).filter(Boolean) : [];
}

function readSong(value: unknown): SongSelectItem | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const title = metadataText(source.title, 200);
  const ccliNumber = source.ccliNumber;
  if (!title || typeof ccliNumber !== "string" || !numberPattern.test(ccliNumber)) return undefined;
  const bpm = source.bpm;
  return {
    title, ccliNumber,
    authors: textList(source.authors, 500),
    copyrights: textList(source.copyrights, 500),
    keys: textList(source.keys, 16),
    ...(typeof bpm === "number" && Number.isInteger(bpm) && bpm >= 1 && bpm <= 400 ? { bpm } : {}),
  };
}

function draftMetadata(song: SongSelectItem): Metadata {
  const authors = metadataText(song.authors.join(", "), 500);
  const copyright = metadataText(song.copyrights.join(" · "), 500);
  return {
    title: song.title, ccliNumber: song.ccliNumber,
    ...(authors ? { authors } : {}),
    ...(copyright ? { copyright } : {}),
    ...(song.keys[0] ? { defaultKey: song.keys[0] } : {}),
    ...(song.bpm !== undefined ? { bpm: song.bpm } : {}),
  };
}

function lookupError(code: unknown, status: number) {
  if (typeof code === "string" && Object.hasOwn(friendlyErrors, code)) return translate(friendlyErrors[code as keyof typeof friendlyErrors]);
  if (status === 401 || status === 403) return translate("events.songSelectAccessDenied");
  if (status === 404) return translate("events.songSelectConnectorDisabled");
  return translate("events.songSelectUnavailable");
}

export function SongSelectLookup({ departmentId, title, ccliNumber, onUse }: {
  departmentId: string;
  title: string;
  ccliNumber?: string | null;
  onUse: (metadata: Metadata) => void;
}) {
  const [mode, setMode] = useState<SearchMode>("title");
  const [draft, setDraft] = useState<string>();
  const [lastSearch, setLastSearch] = useState<Search>();
  const [results, setResults] = useState<Results>();
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState("");
  const [copied, setCopied] = useState(false);
  const request = useRef<AbortController>(null);
  const value = draft ?? (mode === "title" ? title : ccliNumber ?? "");

  useEffect(() => () => request.current?.abort(), [departmentId]);

  function resetSearch() {
    request.current?.abort();
    request.current = null;
    setLastSearch(undefined);
    setResults(undefined);
    setSearching(false);
    setFailure("");
    setCopied(false);
  }

  async function search(criteria: Search) {
    request.current?.abort();
    setCopied(false);
    setResults(undefined);
    setFailure("");
    setLastSearch(undefined);
    const isTitle = criteria.mode === "title";
    if (isTitle ? !criteria.value || criteria.value.length > 255 || /\p{Cc}/u.test(criteria.value) : !numberPattern.test(criteria.value)) {
      setSearching(false);
      setFailure(translate(isTitle ? "events.songSelectTitleInvalid" : "events.songSelectNumberInvalid"));
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setLastSearch(criteria);
    setSearching(true);
    const parameters = isTitle
      ? new URLSearchParams({ query: criteria.value, page: String(criteria.page) })
      : new URLSearchParams({ songNumber: criteria.value });
    try {
      const response = await fetch(lookupPath + "?" + parameters, {
        headers: { "x-department-id": departmentId },
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      const data = payload as { code?: unknown; songs?: unknown; page?: number; hasMore?: unknown } | null;
      if (!response.ok) {
        setFailure(lookupError(data?.code, response.status));
        return;
      }
      if (!Array.isArray(data?.songs) || data.page !== criteria.page) throw new Error("Invalid SongSelect response.");
      const songs = new Map<string, SongSelectItem>();
      for (const row of data.songs) {
        const song = readSong(row);
        if (song) songs.set(song.ccliNumber, song);
      }
      setResults({
        songs: [...songs.values()],
        page: criteria.page,
        hasMore: isTitle && criteria.page < 50 && data.hasMore === true,
      });
    } catch {
      if (!controller.signal.aborted) setFailure(translate("events.songSelectUnavailable"));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setSearching(false);
      }
    }
  }

  function searchFirstPage() {
    void search({ mode, value: value.trim(), page: 1 });
  }

  function searchOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!searching) searchFirstPage();
  }

  return <details className="song-select-lookup" onToggle={event => { if (!event.currentTarget.open) resetSearch(); }}>
    <summary>{translate("events.songSelectLookup")}</summary>
    <p>{translate("events.songSelectSource")}</p>
    <div className="song-select-query">
      <label>{translate("events.songSelectMode")}<select value={mode} onChange={event => {
        setMode(event.currentTarget.value === "number" ? "number" : "title");
        setDraft(undefined);
        resetSearch();
      }}>
        <option value="title">{translate("events.songTitle")}</option>
        <option value="number">{translate("events.ccliNumber")}</option>
      </select></label>
      <label>{translate(mode === "title" ? "events.songTitle" : "events.ccliNumber")}<input
        autoComplete="off" maxLength={mode === "title" ? 255 : 12} inputMode={mode === "title" ? "search" : "numeric"}
        value={value} onKeyDown={searchOnEnter} onChange={event => {
          setDraft(event.currentTarget.value);
          resetSearch();
        }}
      /></label>
      <button className="button button-secondary" type="button" disabled={searching} onClick={searchFirstPage}>{translate("events.songSelectSearch")}</button>
    </div>
    {searching && <p role="status">{translate("events.songSelectSearching")}</p>}
    {failure && <div className="button-row">
      <p role="alert">{failure}</p>
      {lastSearch && <button className="button button-secondary" type="button" onClick={() => void search(lastSearch)}>{translate("events.tryAgain")}</button>}
    </div>}
    {copied && <p role="status">{translate("events.songSelectCopied")}</p>}
    {results && <>
      {results.songs.length ? <ul className="song-select-results">
        {results.songs.map(song => <li key={song.ccliNumber}>
          <div><strong>{song.title}</strong>
            <small>{["CCLI #" + song.ccliNumber, song.authors.join(", "), song.keys.join(", "), song.bpm && song.bpm + " BPM"].filter(Boolean).join(" · ")}</small>
            {song.copyrights.length > 0 && <small>{translate("events.songCopyright")} · {metadataText(song.copyrights.join(" · "), 500)}</small>}
          </div>
          <button className="button button-secondary" type="button"
            aria-label={translate("events.songSelectUseNamed").replace("{title}", song.title)}
            onClick={() => {
              setDraft(value);
              onUse(draftMetadata(song));
              setCopied(true);
            }}>{translate("events.songSelectUse")}</button>
        </li>)}
      </ul> : <p role="status">{translate("events.songSelectEmpty")}</p>}
      {lastSearch?.mode === "title" && (results.page > 1 || results.hasMore) && <nav className="button-row" aria-label={translate("events.songSelectPagination")}>
        <button type="button" className="button button-secondary" disabled={results.page <= 1}
          onClick={() => void search({ ...lastSearch, page: results.page - 1 })}>{translate("events.songSelectPrevious")}</button>
        <span>{translate("events.songSelectPage").replace("{page}", String(results.page))}</span>
        <button type="button" className="button button-secondary" disabled={!results.hasMore}
          onClick={() => void search({ ...lastSearch, page: results.page + 1 })}>{translate("events.songSelectNext")}</button>
      </nav>}
    </>}
  </details>;
}
