import { useEffect, useRef, useState } from "react";
import type { Contact } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";
import "./event-staffing-suggestions.css";

export const staffingSuggestionReasonLabels = {
  absence: "Unavailable at this event",
  declined: "Declined a request for this event",
  "monthly-limit": "Would exceed the monthly role limit",
  "time-restricted": "Outside the volunteer’s allowed time",
  "time-preferred": "Outside the volunteer’s preferred time",
  "partner-together": "Together preference matches",
  "partner-apart": "Separate preference conflicts",
  "duty-within-week": "Another duty within one week",
  "duty-within-two-weeks": "Another duty within two weeks",
  "overlapping-duty": "Another duty overlaps this event",
  "candidate-group": "Member of a linked candidate group",
  workload: "Recent and planned workload",
} as const;

type Position = { index: number; name: string };
type Candidate = { contactId: string; score: number; reasons: { code: keyof typeof staffingSuggestionReasonLabels; points: number; value?: number }[] };
type Suggestions = { positions: Position[]; candidates: Candidate[]; total: number };
type Result = { key: string; status: "loading" } | { key: string; status: "error"; message: string }
  | { key: string; status: "ready"; suggestions: Suggestions };
type Props = {
  departmentId: string;
  eventId: string;
  positions: Position[];
  groupId?: string;
  contacts: readonly Contact[];
  labels?: ReadonlyMap<string, string>;
  selectedId: string;
  disabled: boolean;
  onChoose: (id: string) => void;
  t: (message: string) => string;
};

export function EventStaffingSuggestions({ departmentId, eventId, positions, groupId, contacts, labels, selectedId, disabled, onChoose, t }: Props) {
  const key = JSON.stringify([departmentId, eventId, groupId ?? "", positions]);
  const [result, setResult] = useState<Result>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [key]);
  const current = result?.key === key ? result : undefined;
  const available = new Map(contacts.map(person => [person.id, labels?.get(person.id) ?? [person.firstName, person.lastName].join(" ").trim()]));
  const points = new Intl.NumberFormat(getActiveLanguage(), { signDisplay: "exceptZero" });

  async function load() {
    if (positions.length === 0 || disabled) return;
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setResult({ key, status: "loading" });
    try {
      const query = new URLSearchParams({ positions: positions.map(position => position.index).join(","),
        ...(groupId ? { groupId } : {}) });
      const response = await fetch("/api/events/" + encodeURIComponent(eventId) + "/staffing-suggestions?" + query,
        { headers: { "x-department-id": departmentId }, signal: next.signal, cache: "no-store" });
      const suggestions = await response.json() as Suggestions & { error?: string };
      if (!response.ok || !Array.isArray(suggestions.positions) || !Array.isArray(suggestions.candidates)) {
        throw new Error(suggestions.error ?? "Could not load staffing suggestions.");
      }
      if (suggestions.positions.length !== positions.length || suggestions.positions.some((position, index) =>
        position.index !== positions[index].index || position.name !== positions[index].name)) {
        throw new Error("One or more staffing roles changed. Refresh the event and choose again.");
      }
      if (!next.signal.aborted) setResult({ key, status: "ready", suggestions });
    } catch (cause) {
      if (!next.signal.aborted) setResult({ key, status: "error",
        message: cause instanceof Error ? cause.message : "Could not load staffing suggestions." });
    }
  }

  const candidates = current?.status === "ready" ? current.suggestions.candidates.filter(person => available.has(person.contactId)) : [];
  return <div className="event-staffing-suggestions">
    <button type="button" className="button button-secondary" disabled={disabled || !positions.length || current?.status === "loading"}
      onClick={() => void load()}>{t(current?.status === "ready" ? "Refresh suggestions" : "Suggest volunteers")}</button>
    {current?.status === "loading" && <p role="status">{t("Finding suggested volunteers…")}</p>}
    {current?.status === "error" && <p role="alert">{t(current.message)}</p>}
    {current?.status === "ready" && (candidates.length ? <>
      <p aria-live="polite">{t("Showing {shown} of {total} eligible volunteers.")
        .replace("{shown}", String(candidates.length)).replace("{total}", String(current.suggestions.total))}</p>
      <ol className="event-staffing-suggestions-list" aria-label={t("Ranked staffing suggestions")}>{candidates.map(candidate => {
        const name = available.get(candidate.contactId) ?? "";
        return <li key={candidate.contactId}>
          <div className="event-staffing-suggestion-heading">
            <strong>{name}</strong><span>{t("Score")} {points.format(candidate.score)}</span>
            <button type="button" className="button button-secondary" disabled={disabled || candidate.contactId === selectedId}
              aria-label={t("Select volunteer") + " · " + name} onClick={() => onChoose(candidate.contactId)}>
              {t(candidate.contactId === selectedId ? "Selected" : "Select volunteer")}
            </button>
          </div>
          {candidate.reasons.length ? <ul>{candidate.reasons.map(reason => <li key={reason.code}>
            {t(staffingSuggestionReasonLabels[reason.code])} <span>{points.format(reason.points)}</span>
          </li>)}</ul> : <p>{t("No ranking adjustments.")}</p>}
        </li>;
      })}</ol>
    </> : <p>{t("No suggested volunteers match these roles.")}</p>)}
  </div>;
}
