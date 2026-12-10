import { useCallback, useEffect, useRef, useState } from "react";
import { GroupMeetingCompletion } from "../../GroupMeetingCompletion";
import { setGroupAttendanceCompletion, type CompletionFeedbackDraft, type GroupAttendanceStatus } from "../../group-attendance";
import { checkInLocationDate, checkInOccurrenceKey } from "../../check-in-navigation";
import { useCheckInLabelTemplates } from "./CheckInLabelTemplates";
import { checkInPrintItems, readCheckInPrintOptions, writeCheckInPrintDocument, type CheckInPrintOptions } from "./printing";
import type { CalendarAppointmentTarget, ModuleRealtime } from "../../module-registry";

type Appointment = { appointmentId: string; originalOccurrenceStartAt: string; occurrenceStartAt: string; viewStartsAt?: string; title: string; calendarName: string; calendarScope: string; groupId?: string | null; signupGroupId?: string | null };
type Group = { id: string; name: string; status?: string; importedFrom?: string };
type Attendee = { groupId: string; contactId: string; firstName: string; lastName: string; role: string | null; status: GroupAttendanceStatus };
type PrintPerson = Pick<Attendee, "firstName" | "lastName"> & { groups: string[] };
type Roster = { groups: Group[]; meetings: { id: string; groupId: string; completedAt: string | null }[]; attendees: Attendee[] };

const occurrenceValue = (appointment: Appointment) =>
  checkInOccurrenceKey({ appointmentId: appointment.appointmentId, originalStartAt: appointment.originalOccurrenceStartAt });

export function CalendarGroupAttendance({ departmentId, csrfToken, timeZone, parentByGroup, realtime, initialTarget, printOptions = readCheckInPrintOptions(""), onBack }: {
  departmentId: string; csrfToken: string; timeZone: string; parentByGroup: ReadonlyMap<string, string>; realtime?: ModuleRealtime; initialTarget?: CalendarAppointmentTarget; printOptions?: CheckInPrintOptions; onBack: () => void;
}) {
  const labelTemplates = useCheckInLabelTemplates(departmentId, realtime);
  const [date, setDate] = useState(() => initialTarget?.date ?? checkInLocationDate(timeZone));
  const [linkedTarget, setLinkedTarget] = useState(initialTarget);
  const [groupDirectory, setGroups] = useState<Group[]>();
  const groups = groupDirectory ?? [];
  const [appointments, setAppointments] = useState<{ date: string; rows: Appointment[] }>();
  const [selected, setSelected] = useState(() => initialTarget ? checkInOccurrenceKey(initialTarget) : "");
  const preselected = useRef("");
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [includeChildren, setIncludeChildren] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; revision: number; roster: Roster }>();
  const [search, setSearch] = useState("");
  const [hidePresent, setHidePresent] = useState(false);
  const [rosterView, setRosterView] = useState<"groups" | "people">("groups");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const request = useCallback(async <T,>(path: string, signal?: AbortSignal, body?: object): Promise<T> => {
    const response = await fetch(path, {
      cache: "no-store", signal, ...(body ? { method: "PUT", body: JSON.stringify(body) } : {}),
      headers: { "x-department-id": departmentId, ...(body ? { "x-csrf-token": csrfToken, "content-type": "application/json" } : {}) },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not load calendar check-in.");
    return data as T;
  }, [departmentId, csrfToken]);

  useEffect(() => {
    const controller = new AbortController();
    void request<Group[]>("/api/groups", controller.signal).then(rows => {
      if (!controller.signal.aborted) setGroups(rows.filter(group => group.status === "active" && !group.importedFrom));
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ from: date + "T00:00:00", to: date + "T23:59:59", displayTimeZone: "location" });
    async function loadAppointments() {
      const endpoint = "/api/modules/church-calendar/appointments?";
      const rows = (await request<Appointment[]>(endpoint + query, controller.signal)).filter(row => row.calendarScope !== "personal");
      if (controller.signal.aborted) return;
      if (linkedTarget?.date === date) {
        const key = checkInOccurrenceKey(linkedTarget);
        if (!rows.some(row => occurrenceValue(row) === key)) {
          const exactQuery = new URLSearchParams(query);
          exactQuery.set("appointmentId", linkedTarget.appointmentId);
          const exact = (await request<Appointment[]>(endpoint + exactQuery, controller.signal))
            .find(row => row.calendarScope !== "personal" && occurrenceValue(row) === key);
          if (controller.signal.aborted) return;
          if (exact) rows.unshift(exact);
          else {
            setSelected("");
            setError("The linked appointment is no longer available for Check-in on this date.");
          }
        }
      }
      setAppointments({ date, rows });
    }
    void loadAppointments().catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [date, linkedTarget, request]);

  const choices = appointments?.date === date ? appointments.rows : [];
  const appointment = choices.find(item => occurrenceValue(item) === selected);
  useEffect(() => {
    if (!appointment || !groupDirectory || preselected.current === selected) return;
    preselected.current = selected;
    const group = [appointment.groupId, appointment.signupGroupId].find(id => groupDirectory.some(item => item.id === id));
    if (group) setGroupIds([group]);
  }, [appointment, groupDirectory, selected]);
  const path = appointment ? "/api/modules/church-calendar/appointments/" + appointment.appointmentId + "/check-in/" + encodeURIComponent(appointment.originalOccurrenceStartAt) : "";
  const selectedGroups = new Set(groupIds);
  if (includeChildren) {
    for (const group of groups) {
      const visited = new Set([group.id]);
      let parent = parentByGroup.get(group.id);
      while (parent && !visited.has(parent)) {
        if (selectedGroups.has(parent)) {
          selectedGroups.add(group.id);
          break;
        }
        visited.add(parent);
        parent = parentByGroup.get(parent);
      }
    }
  }
  const tooManyGroups = selectedGroups.size > 25;
  const groupKey = tooManyGroups ? "" : [...selectedGroups].sort().join(",");
  const rosterKey = JSON.stringify([path, groupKey]);
  const activePrintScope = useRef<string | null>(null);
  useEffect(() => {
    activePrintScope.current = rosterKey;
    return () => { activePrintScope.current = null; };
  }, [rosterKey]);
  const roster = loaded?.key === rosterKey ? loaded.roster : undefined;
  const refreshing = loaded?.revision !== revision;
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    if (!path || !groupKey) return;
    const controller = new AbortController();
    void request<Roster>(path + "?" + new URLSearchParams({ groups: groupKey }), controller.signal).then(data => {
      if (!controller.signal.aborted) setLoaded({ key: rosterKey, revision, roster: data });
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [path, groupKey, rosterKey, request, revision]);

  useEffect(() => {
    if (!realtime || !groupKey || !path) return;
    return realtime.subscribe("core:groups:changed", event => {
      const { payload } = event;
      if (event.departmentId !== departmentId || !payload || typeof payload !== "object") return;
      if ("groupId" in payload && !groupKey.split(",").includes(String(payload.groupId))) return;
      if (!("groupId" in payload) && (!("action" in payload) || ![
        "meeting-attendee-added", "meeting-completed", "meeting-reopened", "meeting-attendance-updated",
        "members-updated", "membership-updated", "membership-bulk-updated", "membership-rules-updated",
        "hierarchy-updated", "lifecycle-updated", "group-visibility-changed",
      ].includes(String(payload.action)))) return;
      setRevision(value => value + 1);
    });
  }, [departmentId, realtime, groupKey, path]);

  function openPrintWindow() {
    const windowForLabels = window.open("", "_blank");
    if (!windowForLabels) {
      setError("Allow pop-ups to open the Check-in print view.");
      return null;
    }
    windowForLabels.opener = null;
    windowForLabels.document.body.textContent = "Preparing Check-in labels…";
    return windowForLabels;
  }

  function finishLabels(windowForLabels: Window, people: PrintPerson[]) {
    if (!appointment || windowForLabels.closed) return;
    try {
      const items = people.flatMap(person => checkInPrintItems(person, appointment.title, "", "labels", printOptions,
        { templates: labelTemplates.data?.templates, date }));
      writeCheckInPrintDocument(windowForLabels.document, "Calendar check-in name labels", items, printOptions);
      windowForLabels.focus();
      windowForLabels.print();
    } catch {
      windowForLabels.close();
      setError("The print preview could not open. Try printing the label again.");
    }
  }

  function printLabels(people: PrintPerson[]) {
    if (!appointment || busy || refreshing || !people.length) return;
    const windowForLabels = openPrintWindow();
    if (windowForLabels) finishLabels(windowForLabels, people);
  }

  async function mark(row: Attendee, print = false) {
    if (!path || busy || refreshing || meetingsByGroup.get(row.groupId)?.completedAt) return;
    const present = row.status !== "present";
    const windowForLabels = print && present ? openPrintWindow() : null;
    if (print && !windowForLabels) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await request<{ status: GroupAttendanceStatus }>(path + "/groups/" + row.groupId + "/attendees/" + row.contactId,
        undefined, { present, expectedStatus: row.status });
      if (windowForLabels) {
        if (activePrintScope.current === rosterKey && saved.status === "present") finishLabels(windowForLabels, [labelPerson(row)]);
        else windowForLabels.close();
      }
      setNotice(present ? "Attendance recorded." : "Attendance reset.");
      refresh();
    } catch (reason) {
      windowForLabels?.close();
      setError(reason instanceof Error ? reason.message : "Could not record attendance.");
      refresh();
    } finally { setBusy(false); }
  }

  async function finishMeeting(meeting: Roster["meetings"][number], feedback?: CompletionFeedbackDraft) {
    setBusy(true);
    setError("");
    try {
      await setGroupAttendanceCompletion(meeting.id, departmentId, csrfToken, meeting.completedAt, feedback);
      refresh();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change meeting completion.");
      refresh();
      return false;
    } finally { setBusy(false); }
  }

  const term = search.trim().toLocaleLowerCase();
  const visibleAttendees = roster?.attendees.filter(row => (!hidePresent || row.status !== "present")
    && (!term || (row.firstName + " " + row.lastName).toLocaleLowerCase().includes(term))) ?? [];
  const meetingsByGroup = new Map(roster?.meetings.map(meeting => [meeting.groupId, meeting]));
  const groupNames = new Map(roster?.groups.map(group => [group.id, group.name]));
  const attendeesByPerson = new Map<string, Attendee[]>();
  for (const row of visibleAttendees) {
    const memberships = attendeesByPerson.get(row.contactId) ?? [];
    memberships.push(row);
    attendeesByPerson.set(row.contactId, memberships);
  }
  function labelPerson(row: Attendee, memberships = [row]): PrintPerson {
    return { firstName: row.firstName, lastName: row.lastName,
      groups: [...new Set(memberships.map(item => groupNames.get(item.groupId) ?? "").filter(Boolean))] };
  }
  const presentLabels = Array.from(attendeesByPerson.values()).flatMap(memberships => {
    const present = memberships.filter(row => row.status === "present");
    return present.length ? [labelPerson(present[0], present)] : [];
  });
  function attendanceControl(row: Attendee, groupName: string) {
    const completed = Boolean(meetingsByGroup.get(row.groupId)?.completedAt);
    return <>
      <span>{row.status === "present" ? "Present" : row.status === "excused" ? "Excused" : "Absent"}</span>
      <button type="button" className="checkin-print" disabled={busy || refreshing || completed}
        aria-label={(row.status === "present" ? "Reset " : "Mark present: ") + row.firstName + " " + row.lastName + " · " + groupName}
        onClick={() => void mark(row)}>{row.status === "present" ? "Reset" : "Mark present"}</button>
      {row.status === "present" ? <button type="button" className="checkin-print" disabled={busy || refreshing}
        aria-label={"Print label for " + row.firstName + " " + row.lastName + " · " + groupName}
        onClick={() => printLabels([labelPerson(row)])}>Print label</button> :
        <button type="button" className="checkin-print" disabled={busy || refreshing || completed}
          aria-label={"Check in and print label for " + row.firstName + " " + row.lastName + " · " + groupName}
          onClick={() => void mark(row, true)}>Check in &amp; print</button>}
    </>;
  }
  return <main className="checkin-module">
    <header className="checkin-heading"><div><h1>Calendar appointment check-in</h1></div>
      <button className="checkin-print" type="button" disabled={busy} onClick={onBack}>Back to service check-in</button>
    </header>
    <section className="checkin-setup">
      <label>Date<input type="date" value={date} disabled={busy} onChange={event => {
        setLinkedTarget(undefined); preselected.current = ""; setDate(event.target.value); setSelected(""); setError(""); setNotice("");
      }} /></label>
      <label>Calendar appointment<select value={selected} disabled={busy || appointments?.date !== date} onChange={event => {
        setLinkedTarget(undefined); preselected.current = ""; setSelected(event.target.value); setError(""); setNotice("");
      }}>
        <option value="">Select a calendar appointment</option>
        {choices.map(item => <option key={occurrenceValue(item)} value={occurrenceValue(item)}>
          {(item.viewStartsAt ?? item.occurrenceStartAt).slice(11, 16)} · {item.title} · {item.calendarName}
        </option>)}
      </select></label>
      <fieldset disabled={busy}>
        <legend>Groups for this roster</legend>
        {groups.map(group => <label key={group.id}><input type="checkbox" checked={groupIds.includes(group.id)}
          disabled={groupIds.length >= 25 && !groupIds.includes(group.id)}
          onChange={event => { setError(""); setNotice(""); setGroupIds(ids => (event.target.checked ? [...ids, group.id].sort() : ids.filter(id => id !== group.id))); }} /> {group.name}</label>)}
        {parentByGroup.size > 0 && <label><input type="checkbox" checked={includeChildren}
          onChange={event => setIncludeChildren(event.target.checked)} /> Include subgroups</label>}
      </fieldset>
    </section>
    {tooManyGroups && <p role="alert">Select up to 25 groups, including subgroups.</p>}
    {error && <p className="checkin-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && path && groupKey && !roster && <button type="button" className="checkin-print" onClick={() => { setError(""); refresh(); }}>Retry loading attendance</button>}
    {appointments?.date === date && choices.length === 0 && <p>No community or group appointments are scheduled for this date.</p>}
    {path && groupKey && !roster && !error && <p role="status">Loading group attendance…</p>}
    {roster && <>
      <div className="checkin-toolbar">
        <label>Display roster<select value={rosterView} onChange={event => setRosterView(event.target.value === "people" ? "people" : "groups")}>
          <option value="groups">By group</option><option value="people">By person</option>
        </select></label>
        <label>Find attendee<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label><input type="checkbox" checked={hidePresent} onChange={event => setHidePresent(event.target.checked)} /> Hide present attendees</label>
        <button type="button" className="checkin-print" disabled={busy || refreshing || !presentLabels.length}
          onClick={() => printLabels(presentLabels)}>Print visible present labels</button>
        <button type="button" className="checkin-print" disabled={busy} onClick={refresh}>Refresh attendance</button>
      </div>
      {roster.groups.map(group => {
        const meeting = meetingsByGroup.get(group.id);
        const rows = roster.attendees.filter(row => row.groupId === group.id);
        const visible = visibleAttendees.filter(row => row.groupId === group.id);
        return <section key={group.id} aria-label={group.name} className="checkin-roster">
          <div className="checkin-toolbar">
            <h2>{group.name}</h2>
            <strong>{rows.filter(row => row.status === "present").length} present</strong>
            {meeting?.completedAt && <strong>Attendance completed.</strong>}
            {meeting && <GroupMeetingCompletion key={meeting.id} meetingId={meeting.id} departmentId={departmentId}
              completedAt={meeting.completedAt} disabled={busy || refreshing} buttonClass="checkin-print"
              onComplete={feedback => finishMeeting(meeting, feedback)} />}
          </div>
          {rosterView === "groups" && <>
            {visible.map(row => <article className={"checkin-person" + (row.status === "present" ? " is-present" : "")} key={row.contactId}>
              <div className="checkin-person-info"><strong>{row.firstName} {row.lastName}</strong>{row.role && <span>{row.role}</span>}</div>
              {attendanceControl(row, group.name)}
            </article>)}
            {!visible.length && <p>No attendees match this view.</p>}
          </>}
        </section>;
      })}
      {rosterView === "people" && <section className="checkin-roster" aria-label="Combined attendee roster">
        {Array.from(attendeesByPerson, ([contactId, memberships]) => <section key={contactId}>
          <h3>{memberships[0].firstName} {memberships[0].lastName}</h3>
          {memberships.map(row => {
            const groupName = groupNames.get(row.groupId) ?? "";
            return <article key={row.groupId} className={"checkin-person" + (row.status === "present" ? " is-present" : "")}>
              <div className="checkin-person-info"><strong>{groupName}</strong>{row.role && <span>{row.role}</span>}</div>
              {attendanceControl(row, groupName)}
            </article>;
          })}
        </section>)}
        {!attendeesByPerson.size && <p>No attendees match this view.</p>}
      </section>}
    </>}
  </main>;
}
