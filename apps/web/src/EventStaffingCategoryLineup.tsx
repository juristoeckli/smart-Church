import { useEffect, useRef, useState } from "react";
import type { Contact, ServiceEvent } from "@smart-church/contracts";
import { staffingSuggestionReasonLabels } from "./EventStaffingSuggestions";
import { getActiveLanguage } from "./i18n";
import "./event-staffing-suggestions.css";

type Candidate = { contactId: string; score: number; reasons: { code: keyof typeof staffingSuggestionReasonLabels; points: number }[] };
type Position = { index: number; name: string; staffingRoleId: string | null; suggestedContactId: string | null;
  eligibleCount: number; candidateGroupsConfigured: boolean; candidates: Candidate[];
  excluded: { absence: number; overlap: number; alreadyAssigned: number } };
type Lineup = { rosterRevision: string; category: string; positions: Position[] };
type Props = { departmentId: string; eventId: string; category: string; csrfToken: string;
  contacts: readonly Contact[]; groups?: readonly { id: string; name: string }[];
  onApplied: (event: ServiceEvent) => void | Promise<void>; t: (message: string) => string };

export function EventStaffingCategoryLineup({ departmentId, eventId, category, csrfToken, contacts, groups = [], onApplied, t }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [lineup, setLineup] = useState<Lineup>();
  const [selection, setSelection] = useState<Record<number, string>>({});
  const [groupId, setGroupId] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const readController = useRef<AbortController | null>(null);
  const root = "/api/events/" + encodeURIComponent(eventId);
  const names = new Map(contacts.filter(contact => !contact.archivedAt).map(contact =>
    [contact.id, [contact.firstName, contact.lastName].join(" ").trim()]));
  const signed = new Intl.NumberFormat(getActiveLanguage(), { signDisplay: "exceptZero" });

  useEffect(() => {
    setLineup(undefined);
    setSelection({});
    setGroupId("");
    setExpanded(false);
    setLoading(false);
    setError("");
    return () => readController.current?.abort();
  }, [departmentId, eventId, category]);

  async function readLineup(filter = groupId) {
    if (saving) return;
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    setExpanded(true);
    setLoading(true);
    setLineup(undefined);
    setSelection({});
    setError("");
    try {
      const query = new URLSearchParams({ category, ...(filter ? { groupId: filter } : {}) });
      const response = await fetch(root + "/staffing-lineup?" + query, {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      });
      const result = await response.json() as Lineup & { error?: string };
      if (!response.ok || !Array.isArray(result.positions)) throw new Error(result.error ?? "Could not load the staffing lineup.");
      if (!controller.signal.aborted) {
        setLineup(result);
        setSelection(Object.fromEntries(result.positions.flatMap(position =>
          position.suggestedContactId ? [[position.index, position.suggestedContactId]] : [])));
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load the staffing lineup.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const assignments = (lineup?.positions ?? []).flatMap(position => {
    const contactId = selection[position.index];
    return contactId && names.has(contactId) && position.candidates.some(candidate => candidate.contactId === contactId)
      ? [{ positionIndex: position.index, positionName: position.name, contactId, expectedStaffingRoleId: position.staffingRoleId }] : [];
  });
  const selectedIds = new Set(assignments.map(item => item.contactId));
  const hasDuplicates = selectedIds.size !== assignments.length;

  function close() {
    readController.current?.abort();
    setExpanded(false);
    setLineup(undefined);
    setSelection({});
    setLoading(false);
    setError("");
  }

  async function apply(confirm: boolean) {
    if (saving || loading || hasDuplicates || !lineup || !assignments.length) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(root + "/positions/bulk-assign", {
        method: "POST",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ contactId: null, rosterRevision: lineup.rosterRevision, lineupCategory: lineup.category, confirm, assignments }),
      });
      const result = await response.json() as ServiceEvent & { error?: string };
      if (!response.ok || result.id !== eventId) throw new Error(result.error ?? "Could not apply the staffing lineup.");
      close();
      await onApplied(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not apply the staffing lineup.");
    } finally { setSaving(false); }
  }

  return <section className="event-staffing-category-lineup" aria-label={t("Staffing lineup") + " · " + category}>
    {!expanded && <button type="button" className="button button-secondary"
      onClick={() => void readLineup()}>{t("Suggest category lineup")} · {category}</button>}
    {expanded && <>
      <div className="event-staffing-lineup-heading"><strong>{t("Review staffing lineup")} · {category}</strong>
        <button type="button" className="button button-secondary" disabled={saving} onClick={close}>{t("Close lineup review")}</button>
      </div>
      <div className="event-staffing-lineup-heading">
        {groups.length > 0 && <label>{t("Candidate group")}<select value={groupId} disabled={saving} onChange={change => {
          const value = change.target.value;
          setGroupId(value);
          void readLineup(value);
        }}><option value="">{t("All eligible volunteers")}</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>}
        <button type="button" className="button button-secondary" disabled={loading || saving}
          onClick={() => void readLineup()}>{t("Refresh lineup")}</button>
      </div>
      {loading && <p role="status">{t("Finding a staffing lineup…")}</p>}
      {lineup?.positions.length === 0 && <p>{t("There are no open roles in this category.")}</p>}
      {lineup && lineup.positions.length > 0 && <>
        <p aria-live="polite">{t("{selected} of {total} roles selected for assignment.")
          .replace("{selected}", String(assignments.length)).replace("{total}", String(lineup.positions.length))}</p>
        <ol className="event-staffing-lineup-positions">{lineup.positions.map(position => {
          const alternatives = position.candidates.filter(candidate => names.has(candidate.contactId));
          const current = alternatives.find(candidate => candidate.contactId === selection[position.index]);
          const { absence, overlap, alreadyAssigned } = position.excluded;
          return <li key={position.index}>
            <label>{position.name}<select value={current?.contactId ?? ""} disabled={saving || !alternatives.length}
              onChange={change => { const value = change.target.value; setSelection(previous => ({ ...previous, [position.index]: value })); }}>
              <option value="">{t("Leave unfilled")}</option>
              {alternatives.map(candidate => <option value={candidate.contactId} key={candidate.contactId}
                disabled={candidate.contactId !== current?.contactId && selectedIds.has(candidate.contactId)}>
                {names.get(candidate.contactId)} · {signed.format(candidate.score)}
              </option>)}
            </select></label>
            {!position.candidateGroupsConfigured && <small>{t("Link a candidate group to suggest a volunteer for this role.")}</small>}
            {position.candidateGroupsConfigured && !position.suggestedContactId && <small>{t("No distinct volunteer could be suggested for this role.")}</small>}
            {position.eligibleCount > alternatives.length && <small>{t("Showing {shown} of {total} available alternatives.")
              .replace("{shown}", String(alternatives.length)).replace("{total}", String(position.eligibleCount))}</small>}
            {absence + overlap + alreadyAssigned > 0 && <small>{t("Excluded") + " · " + [
              absence ? t("{count} absent").replace("{count}", String(absence)) : "",
              overlap ? t("{count} with overlapping duties").replace("{count}", String(overlap)) : "",
              alreadyAssigned ? t("{count} already assigned here").replace("{count}", String(alreadyAssigned)) : "",
            ].filter(Boolean).join(" · ")}</small>}
            {Boolean(current?.reasons.length) && <ul>{current!.reasons.map(reason => <li key={reason.code}>
              {t(staffingSuggestionReasonLabels[reason.code])} <small>{signed.format(reason.points)}</small>
            </li>)}</ul>}
          </li>;
        })}</ol>
        <div className="event-staffing-lineup-actions">
          <button type="button" className="button button-secondary" disabled={saving || hasDuplicates || !assignments.length}
            onClick={() => void apply(false)}>{t("Request lineup assignments")}</button>
          <button type="button" className="button button-primary" disabled={saving || hasDuplicates || !assignments.length}
            onClick={() => void apply(true)}>{t("Confirm lineup assignments")}</button>
        </div>
      </>}
      {error && <p role="alert">{t(error)}</p>}
    </>}
  </section>;
}
