import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { EventRegistration } from "@smart-church/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { captureSignupAnswers, signupAnswerFields, type SignupQuestion } from "./modules/community/signup-form.js";
import { promoteAutomaticEventWaitlist, type EventWaitlistMode } from "./event-registration-waitlist.js";

type RegistrationSeat = Pick<EventRegistration, "firstName" | "lastName"> & { answers?: Record<string, string> };
export type EventRegistrationInput = RegistrationSeat & { email: string; formRevision?: string; guests?: RegistrationSeat[] };
export type RegistrationReceipt = Pick<EventRegistration, "firstName" | "lastName"> & { cancellationToken: string };
export type RegistrationEvent = {
  id: string; department_id: string; title: string; event_date: string; registration_capacity: number | null;
  registration_form_revision: string | null; registration_questions: SignupQuestion[]; registration_waitlist_mode: EventWaitlistMode;
};
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

const attendeeName = { type: "string", minLength: 1, maxLength: 80 } as const;
const seatFields = { firstName: attendeeName, lastName: attendeeName } as const;
const uuid = { type: "string", format: "uuid" } as const;
export const eventRegistrationFields = {
  ...seatFields,
  email: { type: "string", minLength: 3, maxLength: 254, format: "email" },
  ...signupAnswerFields,
  guests: { type: "array", maxItems: 9, items: { type: "object", additionalProperties: false,
    required: ["firstName", "lastName"], properties: { ...seatFields, answers: signupAnswerFields.answers } } },
} as const;

export function normalizeEventRegistration(input: EventRegistrationInput) {
  const email = input.email.trim().toLowerCase();
  const seats = [input, ...(input.guests ?? [])].map(({ firstName, lastName, answers }) => ({
    firstName: firstName.trim(), lastName: lastName.trim(), answers,
  }));
  if (!seats[0].firstName || !seats[0].lastName || !email) return { error: "Enter your name and email address." } as const;
  if (seats.some(seat => !seat.firstName || !seat.lastName)) {
    return { error: "Enter a first and last name for each attendee." } as const;
  }
  return { email, seats, formRevision: input.formRevision?.toLowerCase() };
}

type NormalizedRegistration = Exclude<ReturnType<typeof normalizeEventRegistration>, { error: string }>;
type RegistrationResult =
  | { error: string; status: 400 | 409; code?: "form-changed" | "capacity-full" }
  | { status: EventRegistration["status"]; registeredCount: number; registrations: EventRegistration[]; receipts: RegistrationReceipt[]; promotedIds: string[] };

export async function saveEventRegistrationParty(
  client: Pick<PoolClient, "query">,
  event: RegistrationEvent,
  party: NormalizedRegistration,
  publicRegistration?: { waitlistEmail?: boolean },
): Promise<RegistrationResult> {
  // Both entry points lock the event row before validating and counting seats.
  const form = { revision: event.registration_form_revision, questions: event.registration_questions };
  const seats = [];
  for (const seat of party.seats) {
    const answers = captureSignupAnswers(form, party.formRevision, seat.answers);
    if ("error" in answers) return answers.status === 409 ? { ...answers, code: "form-changed" } as const : answers;
    seats.push({ firstName: seat.firstName, lastName: seat.lastName, answers: answers.saved });
  }
  const duplicate = await client.query(
    "SELECT 1 FROM event_registrations WHERE event_id=$1 AND lower(email)=$2 AND status IN ('registered','waitlisted') LIMIT 1",
    [event.id, party.email],
  );
  if (duplicate.rowCount) return { error: "This email address is already registered for the event.", status: 409 } as const;
  const capacity = event.registration_capacity;
  const waitlistMode = event.registration_waitlist_mode;
  const promoted = waitlistMode === "automatic" ? await promoteAutomaticEventWaitlist(client, event.id) : undefined;
  const { rows: [counts] } = await client.query<{ registered: number; queued: boolean }>(
    `SELECT count(*) FILTER (WHERE status='registered')::int AS registered,
            ($2::boolean AND COALESCE(bool_or(status='waitlisted'),false)) AS queued
       FROM event_registrations WHERE event_id=$1 AND status IN ('registered','waitlisted')`,
    [event.id, waitlistMode === "automatic"],
  );
  const tooLarge = capacity !== null && seats.length > capacity;
  const exceedsCapacity = capacity !== null && counts.registered + seats.length > capacity;
  if ((waitlistMode === "disabled" && exceedsCapacity) || (waitlistMode === "automatic" && tooLarge)) {
    return { error: "There are not enough available places for this registration.", status: 409, code: "capacity-full" };
  }
  const status = exceedsCapacity || counts.queued ? "waitlisted" : "registered";
  const partyId = seats.length > 1 ? randomUUID() : null;
  const registrations: EventRegistration[] = [];
  const receipts: RegistrationReceipt[] = [];
  for (const [index, seat] of seats.entries()) {
    const cancellationToken = publicRegistration ? randomBytes(32).toString("hex") : null;
    const { rows: [row] } = await client.query<{ id: string; registered_at: Date }>(
      `INSERT INTO event_registrations
        (id,event_id,first_name,last_name,email,status,cancellation_token_hash,additional_attendee,party_id,answer_snapshot,promotion_email_opted_in_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,CASE WHEN $11::boolean THEN now() ELSE NULL END)
       RETURNING id,registered_at`,
      [randomUUID(), event.id, seat.firstName, seat.lastName, party.email, status,
        cancellationToken ? createHash("sha256").update(cancellationToken).digest("hex") : null,
        index > 0, partyId, JSON.stringify(seat.answers), status === "waitlisted" && publicRegistration?.waitlistEmail === true],
    );
    registrations.push({ id: row.id, firstName: seat.firstName, lastName: seat.lastName, email: party.email, status,
      registeredAt: row.registered_at.toISOString(), partyId, additionalAttendee: index > 0 });
    if (cancellationToken) receipts.push({ firstName: seat.firstName, lastName: seat.lastName, cancellationToken });
  }
  return {
    status, registrations, receipts, promotedIds: promoted?.get(event.id) ?? [],
    registeredCount: counts.registered + (status === "registered" ? seats.length : 0),
  };
}

export function registerOrganizerEventRegistrations(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite,
}: Dependencies) {
  app.post<{ Params: { id: string }; Body: EventRegistrationInput }>("/api/events/:id/registrations", {
    schema: {
      params: { type: "object", required: ["id"], properties: { id: uuid } },
      body: { type: "object", additionalProperties: false, required: ["firstName", "lastName", "email"], properties: eventRegistrationFields },
    },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "The schedule database is unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const party = normalizeEventRegistration(request.body);
    if ("error" in party) return reply.code(400).send({ error: party.error });
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      const { rows: [event] } = await client.query<RegistrationEvent>(
        `SELECT event.id,event.department_id,event.title,event.event_date::text,event.registration_capacity,
                event.registration_form_revision,event.registration_questions,event.registration_waitlist_mode
         FROM service_events event JOIN departments department ON department.id=event.department_id
         LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
         WHERE event.id=$1 AND event.department_id=$2 AND event.source_system IS NULL AND event.cancelled_at IS NULL
           AND event.event_date >= (statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
         FOR UPDATE OF event`, [request.params.id, departmentId],
      );
      if (!event) return reply.code(404).send({ error: "Registration is closed for this event." });
      if (!await lockDepartmentForWrite(client, departmentId)) return reply.code(423).send({ error: "This location is read-only." });
      const result = await saveEventRegistrationParty(client, event, party);
      if ("error" in result) {
        return reply.code(result.status).send({ error: result.error, ...("code" in result ? { code: result.code } : {}) });
      }
      await client.query("COMMIT");
      committed = true;
      return reply.code(201).send({ registrations: result.registrations, registeredCount: result.registeredCount, promotedIds: result.promotedIds });
    } finally {
      try {
        if (!committed) await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  });
}
