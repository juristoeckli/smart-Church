import { useState, type FormEvent } from "react";
import type { WorshipSongSource } from "@smart-church/contracts";
import { translate } from "./i18n";

export const songSourcePath = "/api/worship/song-sources";
export type SongSources = { canManage: boolean; sources: WorshipSongSource[] };
const blankSource = { name: "", shortCode: "", sortOrder: "0" };

export function WorshipSongSources({ departmentId, csrfToken, sources, onChanged }: {
  departmentId: string; csrfToken: string; sources: readonly WorshipSongSource[]; onChanged: () => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState(blankSource);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function edit(source?: WorshipSongSource) {
    setSelectedId(source?.id ?? "");
    setDraft(source ? { name: source.name, shortCode: source.shortCode ?? "", sortOrder: String(source.sortOrder) } : blankSource);
    setError("");
  }

  async function send(method: "POST" | "PUT" | "DELETE") {
    const path = selectedId ? songSourcePath + "/" + selectedId : songSourcePath;
    const body = method === "DELETE" ? undefined : JSON.stringify({
      name: draft.name, shortCode: draft.shortCode.trim() || null, sortOrder: Number(draft.sortOrder),
    });
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, { method, body, headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
        ...(body ? { "content-type": "application/json" } : {}) } });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? translate("events.songSourceRequestFailed"));
      }
      if (method === "DELETE") edit();
      else {
        const saved: WorshipSongSource = await response.json();
        edit(saved);
      }
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translate("events.songSourceRequestFailed"));
    } finally { setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(selectedId ? "PUT" : "POST");
  }

  return <section className="worship-song-category-manager" aria-label={translate("events.songSourceSettings")}>
    <label>{translate("events.arrangementSource")}<select value={selectedId} disabled={busy} onChange={event =>
      edit(sources.find(source => source.id === event.target.value))}>
      <option value="">{translate("events.songSourceAdd")}</option>
      {sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
    </select></label>
    <form className="worship-category-fields" onSubmit={save}>
      <label>{translate("events.songSourceName")}<input value={draft.name} maxLength={100} required
        onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /></label>
      <label>{translate("events.songSourceShortCode")}<input value={draft.shortCode} maxLength={20}
        onChange={event => setDraft(current => ({ ...current, shortCode: event.target.value }))} /></label>
      <label>{translate("events.songSourceSortOrder")}<input type="number" step={1} min={-2147483648} max={2147483647} required
        value={draft.sortOrder} onChange={event => setDraft(current => ({ ...current, sortOrder: event.target.value }))} /></label>
      <button className="button button-primary" type="submit" disabled={busy}>{translate("events.songSourceSave")}</button>
      {selectedId && <button className="button button-secondary" type="button" disabled={busy} onClick={() => {
        if (window.confirm(translate("events.songSourceDelete") + " · " + draft.name + "?")) void send("DELETE");
      }}>{translate("events.songSourceDelete")}</button>}
    </form>
    {error && <p role="alert" className="user-access-feedback user-access-feedback-error">{error}</p>}
  </section>;
}
