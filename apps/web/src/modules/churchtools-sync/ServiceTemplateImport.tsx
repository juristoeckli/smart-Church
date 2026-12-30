import { useState } from "react";

type Kind = "event" | "agenda";
type Row = {
  sourceId: string; name: string; description: string; positions: Array<{ name: string; category?: string }>;
  items: Array<{ title: string; responsiblePositions?: string[]; durationMinutes?: number; notes?: string; songId?: string }>;
  defaults?: { title?: string; startTime?: string; endTime?: string; administratorCount: number } | null;
  status: string; omitted: string[]; blocked: string[];
  calendarMapping?: { sourceCalendarKey: string; calendarId: string | null; calendarName: string | null };
  staffingMappings?: Array<{ sourceStaffingRoleKey: string; sourceName: string; sourceCategory?: string; count: number; staffingRoleId: string | null; staffingRoleName: string | null }>;
};
type Review = {
  reviewHash: string;
  rows: Row[];
  calendarChoices?: Array<{ id: string; name: string; scope: "community" | "group" }>;
  staffingRoleChoices?: Array<{ id: string; name: string; category: string }>;
};
const endpoint = "/api/modules/sync/churchtools/service-templates";
const labels: Record<string, string> = {
  create: "Ready to import", already_imported: "Already imported", source_changed: "Source changed since import",
  archived_local_copy: "Local copy is archived", unsupported: "Needs review", name_conflict: "Template name conflict",
  unavailable_role_teams: "Some team names are unavailable. Check role mappings before import.",
  invalid_service_roles: "Invalid source role slots", unavailable_role_names: "Source role names were unavailable",
  too_many_volunteer_slots: "More than 40 volunteer slots", description_shortened: "Description shortened to 1,000 characters",
  default_event_title: "Default event title could not be copied", default_calendar: "Default calendar needs a verified shared calendar link",
  default_event_time_and_duration: "Some event time defaults could not be copied",
  default_event_administrators: "Some event administrators could not be matched", default_event_facts: "Default recorded fact values",
  invalid_or_oversized_agenda: "Missing agenda items or more than 100 items", instance_agenda_has_occurrence_times: "Source agenda includes occurrence times",
  headings_become_plan_items: "Headings become regular plan items", unsupported_agenda_duration: "Durations outside whole minutes",
  agenda_text_shortened: "Some agenda titles or notes were shortened",
  unsupported_agenda_items: "Unsupported agenda items", before_event_anchor: "Before-event placement", source_series_label: "Source series label",
  nothing_importable: "No compatible content", invalid_template_name: "Missing name or name exceeds 160 characters",
  unlinked_songs_or_arrangements: "Songs or arrangements need a local catalog link",
  "agenda.responsible": "Agenda responsibilities", "agenda.serviceGroupNotes": "Role-category notes",
};

function nextMapping(draft: Record<string, string>, source: string, target: string) {
  const next = { ...draft };
  if (target) next[source] = target;
  else delete next[source];
  return next;
}

export function ServiceTemplateImport({ departmentId, csrfToken, t }: {
  departmentId: string; csrfToken: string; t: (message: string) => string;
}) {
  const [kind, setKind] = useState<Kind>("event");
  const [review, setReview] = useState<Review | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [calendarDraft, setCalendarDraft] = useState<Record<string, string>>({});
  const [roleDraft, setRoleDraft] = useState<Record<string, string>>({});
  const [reviewedMappingKey, setReviewedMappingKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const label = (value: string) => t(labels[value] ?? value);
  const calendarMappings = Object.keys(calendarDraft).sort().map(sourceCalendarKey => ({
    sourceCalendarKey, calendarId: calendarDraft[sourceCalendarKey],
  }));
  const staffingRoleMappings = Object.keys(roleDraft).sort().map(sourceStaffingRoleKey => ({
    sourceStaffingRoleKey, staffingRoleId: roleDraft[sourceStaffingRoleKey],
  }));
  const mappingKey = JSON.stringify([calendarMappings, staffingRoleMappings]);
  const reviewCurrent = review !== null && reviewedMappingKey === mappingKey;
  const calendarChoices = review?.calendarChoices ?? [];
  const staffingRoleChoices = review?.staffingRoleChoices ?? [];
  const calendarGroups = new Map<string, string[]>();
  const roleGroups = new Map<string, { name: string; hasName: boolean; templates: string[] }>();
  for (const row of review?.rows ?? []) {
    const missingContent = row.status === "unsupported" && row.blocked.length === 1 && row.blocked[0] === "nothing_importable";
    if (row.status !== "create" && !missingContent) continue;
    if (row.calendarMapping) {
      const { sourceCalendarKey } = row.calendarMapping;
      const templates = calendarGroups.get(sourceCalendarKey) ?? [];
      templates.push(row.name);
      calendarGroups.set(sourceCalendarKey, templates);
    }
    for (const role of row.staffingMappings ?? []) {
      const group = roleGroups.get(role.sourceStaffingRoleKey) ?? {
        name: [role.sourceCategory, role.sourceName || t("Unnamed source role")].filter(Boolean).join(" · "),
        hasName: !!role.sourceName, templates: [],
      };
      group.templates.push(role.count > 1 ? row.name + " × " + role.count : row.name);
      roleGroups.set(role.sourceStaffingRoleKey, group);
    }
  }

  function chooseCalendar(sourceCalendarKey: string, calendarId: string) {
    setError("");
    setCalendarDraft(current => nextMapping(current, sourceCalendarKey, calendarId));
  }
  function changeKind(kind: Kind) {
    setKind(kind);
    setReview(null);
    setCalendarDraft({});
    setRoleDraft({});
    setReviewedMappingKey(undefined);
    setSelected([]);
    setStatus("");
    setError("");
  }
  async function submit(apply = false) {
    if (busy || (apply && (!review || !reviewCurrent || !selected.length))) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ kind, ...(calendarMappings.length ? { calendarMappings } : {}),
          ...(staffingRoleMappings.length ? { staffingRoleMappings } : {}),
          ...(apply && review ? { reviewHash: review.reviewHash, sourceIds: selected } : {}) }),
      });
      const data = await response.json() as Review & { created?: number; error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not review ChurchTools service templates.");
      if (apply) {
        setStatus(data.created ? "Reviewed templates imported into Worship Planning." : "The selected templates were already imported.");
        setReview(null);
        setCalendarDraft({});
        setRoleDraft({});
        setReviewedMappingKey(undefined);
      } else {
        setReview(data);
        setReviewedMappingKey(mappingKey);
      }
      setSelected([]);
    } catch (failure) {
      setReviewedMappingKey(undefined);
      setSelected([]);
      setError(failure instanceof Error ? failure.message : "Could not review ChurchTools service templates.");
    } finally { setBusy(false); }
  }
  return <section className="directory-card sync-controls-card">
    <div><h2>{t("ChurchTools service templates")}</h2>
      <p>{t("Review reusable event templates for volunteer slots or agenda templates for ordered plan items.")}</p></div>
    <div className="form-row">
      <label>{t("Template collection")}<select value={kind} disabled={busy} onChange={(event) => changeKind(event.target.value as Kind)}>
        <option value="event">{t("Event templates")}</option><option value="agenda">{t("Agenda templates")}</option>
      </select></label>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => void submit()}>{t("Review service templates")}</button>
    </div>
    {review && <>
      <p>{t("Imported templates are visible to people at this location.")}</p>
      {calendarGroups.size > 0 && <fieldset disabled={busy}>
        <legend>{t("Default calendars")}</legend>
        {calendarChoices.length ? <p>{t("Choose a shared Smart-Church calendar for each source calendar. The choice applies to all listed templates with that source calendar.")}</p>
          : <p>{t("No shared Smart-Church calendars are available for this review.")}</p>}
        {[...calendarGroups].map(([key, templates]) => {
          const calendarId = calendarDraft[key] ?? "";
          return <label key={key}>{t("Source calendar for these templates")}
            <small>{templates.join(" · ")}</small>
            <select value={calendarId} onChange={event => chooseCalendar(key, event.currentTarget.value)}>
              <option value="">{t("Leave the default calendar unset")}</option>
              {calendarId && !calendarChoices.some(choice => choice.id === calendarId) &&
                <option value={calendarId} disabled>{t("Calendar no longer available")}</option>}
              {calendarChoices.map(choice => <option value={choice.id} key={choice.id}>
                {choice.name} · {t(choice.scope === "community" ? "Community calendar" : "Group calendar")}
              </option>)}
            </select>
          </label>;
        })}
      </fieldset>}
      {roleGroups.size > 0 && <fieldset disabled={busy}>
        <legend>{t("Staffing catalog roles")}</legend>
        {kind === "agenda" && <p>{t("Each distinct agenda role adds one open volunteer slot per template. Repeated cues share that slot.")}</p>}
        {staffingRoleChoices.length ? <p>{t("Link a source role to an existing staffing catalog role for all listed templates.")}</p>
          : <p>{t("No active Smart-Church staffing catalog roles are available for this review.")}</p>}
        {[...roleGroups].map(([key, group]) => {
          const roleId = roleDraft[key] ?? "";
          return <label key={key}>{group.name}
            <small>{group.templates.join(" · ")}</small>
            <select value={roleId} onChange={event => {
              const target = event.currentTarget.value;
              setError("");
              setRoleDraft(current => nextMapping(current, key, target));
            }}>
              <option value="">{t(group.hasName ? "Keep the source role name" : "Leave this role unmapped")}</option>
              {roleId && !staffingRoleChoices.some(choice => choice.id === roleId) &&
                <option value={roleId} disabled>{t("Staffing role no longer available")}</option>}
              {staffingRoleChoices.map(choice => <option value={choice.id} key={choice.id}>
                {choice.category ? choice.category + " · " + choice.name : choice.name}
              </option>)}
            </select>
          </label>;
        })}
      </fieldset>}
      {!reviewCurrent && <p role="status">{t("Review service templates again before importing.")}</p>}
      <fieldset disabled={busy || !reviewCurrent}>
        {!review.rows.length && <p>{t("ChurchTools returned zero visible templates.")}</p>}
        {review.rows.map((template) => <details key={template.sourceId}>
          <summary>{template.name || `#${template.sourceId}`} · {label(template.status)}</summary>
          {template.description && <p>{template.description}</p>}
          {template.defaults?.title && <p>{t("Default event title")} · {template.defaults.title}</p>}
          {template.defaults?.startTime && <p>{t("Default event time")} · {template.defaults.startTime}
            {template.defaults.endTime && `–${template.defaults.endTime}`}</p>}
          {template.calendarMapping?.calendarName && <p>{t("Default calendar")} · {template.calendarMapping.calendarName}</p>}
          {!!template.defaults?.administratorCount && <p>{t("Matched event administrators with staffing access")} · {template.defaults.administratorCount}</p>}
          {!!template.positions.length && <p>{t("Volunteer slots")} · {template.positions.map(({ name, category }) => category ? category + " · " + name : name).join(", ")}</p>}
          {!!template.items.length && <ol>{template.items.map((item, index) => <li key={index}>
            {item.title}{item.durationMinutes != null && ` · ${item.durationMinutes} ${t("minutes")}`}{item.songId && ` · ${t("Linked song")}`}
            {!!item.responsiblePositions?.length && <span data-no-translate> · {item.responsiblePositions.join(", ")}</span>}
            {item.notes && <p>{item.notes}</p>}
          </li>)}</ol>}
          {!!template.omitted.length && <p>{t("Check these source fields")} · {template.omitted.map(label).join(", ")}</p>}
          {!!template.blocked.length && <p>{template.blocked.map(label).join(", ")}</p>}
          {template.status === "create" && <label><input type="checkbox" checked={selected.includes(template.sourceId)}
            disabled={!selected.includes(template.sourceId) && selected.length >= 25}
            onChange={(event) => setSelected((current) => event.target.checked ? [...current, template.sourceId] : current.filter((id) => id !== template.sourceId))} />
            {t("Select this template for import")}</label>}
        </details>)}
        {!!selected.length && <button type="button" className="button button-primary" onClick={() => void submit(true)}>
          {t("Import selected templates")} ({selected.length})
        </button>}
      </fieldset>
    </>}
    {busy && <p role="status">{t("Reading ChurchTools service templates…")}</p>}
    {status && <p role="status">{t(status)}</p>}
    {error && <p role="alert">{t(error)}</p>}
  </section>;
}
