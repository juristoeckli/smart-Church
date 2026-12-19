import type { PoolClient } from "pg";
import type { ServiceEvent } from "@smart-church/contracts";
import { isSourceManagedServicePosition } from "./event-multi-event-staffing.js";
import { appendDutyRequestHistory, type DutyRequestHistoryEntry } from "./event-staffing-request-history.js";
import { queueStaffingRoleWatchChanges } from "./event-staffing-role-watch-changes.js";

export async function syncEventPositionResponses(
  client: PoolClient,
  departmentId: string,
  eventId: string,
  positions: ServiceEvent["positions"],
  previousPositions: ServiceEvent["positions"] = [],
  confirmedPositions: ReadonlySet<number> = new Set(),
) {
  const currentPositions = positions ?? [];
  const oldPositions = previousPositions ?? [];
  const existing = await client.query<{
    position_index: number; contact_id: string; status: "pending" | "accepted" | "declined";
    responded_at: Date | null; updated_at: Date;
    last_confirmed_reminder_email_sent_at: Date | null; last_unanswered_reminder_email_sent_at: Date | null;
  }>(
    `SELECT position_index,contact_id,status,responded_at,updated_at,
            last_confirmed_reminder_email_sent_at,last_unanswered_reminder_email_sent_at
     FROM event_position_responses WHERE event_id=$1 ORDER BY position_index`,
    [eventId],
  );
  const retained = new Map<number, typeof existing.rows[number]>();
  const history: DutyRequestHistoryEntry[] = [];
  for (const response of existing.rows) {
    const previous = oldPositions[response.position_index];
    const next = currentPositions[response.position_index];
    if (previous?.contactId === response.contact_id && next?.contactId === response.contact_id
      && previous.name.trim().toLocaleLowerCase() === next.name.trim().toLocaleLowerCase()) {
      retained.set(response.position_index, response);
    }
  }
  for (const response of existing.rows) {
    if (retained.get(response.position_index) === response) continue;
    const previous = oldPositions[response.position_index];
    if (!previous?.contactId || previous.contactId !== response.contact_id) continue;
    const oldName = previous.name.trim().toLocaleLowerCase();
    const nextIndex = currentPositions.findIndex((position, index) =>
      !retained.has(index)
      && position.contactId === response.contact_id
      && position.name.trim().toLocaleLowerCase() === oldName,
    );
    if (nextIndex < 0) {
      const replacement = currentPositions[response.position_index];
      history.push({ contactId: response.contact_id, positionIndex: response.position_index, positionName: previous.name,
        status: (replacement?.contactId || replacement?.guestAssigneeName) && replacement.name.trim().toLocaleLowerCase() === oldName ? "reassigned" : "cleared" });
      continue;
    }
    retained.set(nextIndex, response);
  }

  const nextResponses = new Map<number, { contactId: string; status: "pending" | "accepted" | "declined" }>();
  await client.query("DELETE FROM event_position_responses WHERE event_id=$1", [eventId]);
  for (let index = 0; index < currentPositions.length; index += 1) {
    const contactId = currentPositions[index].contactId;
    if (!contactId) continue;
    const previousResponse = retained.get(index);
    if (!previousResponse && isSourceManagedServicePosition(currentPositions[index])) continue;
    const changedAt = new Date();
    const status = previousResponse?.status ?? (confirmedPositions.has(index) ? "accepted" : "pending");
    nextResponses.set(index, { contactId, status });
    const respondedAt = previousResponse ? previousResponse.responded_at : status === "accepted" ? changedAt : null;
    if (!previousResponse) history.push({ contactId, positionIndex: index, positionName: currentPositions[index].name, status });
    const sameReminderRole = previousResponse &&
      oldPositions[previousResponse.position_index]?.staffingRoleId?.toLowerCase() === currentPositions[index].staffingRoleId?.toLowerCase();
    await client.query(
      `INSERT INTO event_position_responses
        (event_id,position_index,contact_id,status,responded_at,updated_at,
         last_confirmed_reminder_email_sent_at,last_unanswered_reminder_email_sent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [eventId, index, contactId, status, respondedAt, previousResponse?.updated_at ?? changedAt,
        sameReminderRole ? previousResponse.last_confirmed_reminder_email_sent_at : null,
        sameReminderRole ? previousResponse.last_unanswered_reminder_email_sent_at : null],
    );
  }
  await appendDutyRequestHistory(client, departmentId, eventId, history, "roster");
  await queueStaffingRoleWatchChanges(client, departmentId, eventId, {
    positions: oldPositions,
    responses: new Map(existing.rows.map(row => [row.position_index, { contactId: row.contact_id, status: row.status }])),
  }, { positions: currentPositions, responses: nextResponses });
}
